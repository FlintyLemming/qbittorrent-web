/**
 * Moves the world forward to wall-clock time in small steps: checks and moves finish, magnets get their metadata,
 * the queueing system picks what runs, speeds follow each swarm, data lands in files, downloads finish and turn
 * into seeds, share limits act, trackers re-announce. Nothing runs between requests: each one catches up first.
 */
import type { MockTorrent } from './model'
import { connectedPeers, peerKey, peerProgress } from './peers'
import { prefBool, prefNum } from './prefs'
import { receiveMetadata } from './factory'
import { wave } from './random'
import { autoDownload } from './rss'
import type { World } from './state'
import { distribute, isComplete, isRunning, ratioOf, resetTrackers, wantedDone, wantedSize } from './torrent'
import { API_SHARE_ACTION, atLeast } from './version'

/** Largest integration step (s); a long gap is walked in at most MAX_STEPS steps. */
const STEP = 5
const MAX_STEPS = 240

export function advance(w: World, nowMs: number): void {
  const from = w.lastTick
  if (nowMs <= from) {
    // No time passed (a burst of requests, or a test's frozen clock): still apply what the last action changed.
    settle(w, from / 1000)
    return
  }
  const dt = (nowMs - from) / 1000
  const steps = Math.min(MAX_STEPS, Math.max(1, Math.ceil(dt / STEP)))
  const h = dt / steps
  for (let i = 1; i <= steps; i++) {
    const t = from / 1000 + h * i
    // Background log lines first, so the log stays in time order with what the step writes.
    w.logs.catchUp(t * 1000)
    step(w, t, h)
  }
  w.lastTick = nowMs
  // While RSS processing is on, qBittorrent refreshes every feed each rss_refresh_interval minutes.
  if (prefBool(w.prefs, 'rss_processing_enabled')) w.rss.autoRefresh(nowMs, prefNum(w.prefs, 'rss_refresh_interval', 30))
  if (w.rss.update(nowMs).length) autoDownload(w, nowMs)
}

/** Finished work, schedule and queue brought up to date; torrents that stopped running stop moving data. */
function settle(w: World, now: number): void {
  for (const t of w.torrents.values()) finishWork(w, t, now)
  scheduler(w, now)
  syncQueue(w)
  applyQueue(w)
  for (const t of w.torrents.values()) {
    if (isRunning(t) && !w.sessionPaused) continue
    t.dlspeed = 0
    t.upspeed = 0
    t.live.clear()
  }
}

function step(w: World, now: number, h: number): void {
  settle(w, now)
  transfer(w, now, h)
  for (const t of [...w.torrents.values()]) {
    // A paused session announces nothing.
    if (isRunning(t) && !w.sessionPaused) {
      if (t.trackers.length && now >= t.nextAnnounce) {
        t.nextAnnounce = now + 1800 + (t.seed % 300)
        for (const tr of t.trackers) tr.updatingUntil = now + 1.5
      }
      // A finished announce: the tracker has answered (or failed) at least once.
      for (const tr of t.trackers) if (now >= tr.updatingUntil) tr.contacted = true
    }
    shareLimits(w, t, now)
  }
}

/** Ends checks and moves that are due; hands magnets their metadata once they run long enough. */
function finishWork(w: World, t: MockTorrent, now: number): void {
  const op = t.op
  if (op && now >= op.until) {
    t.op = null
    if (op.kind === 'moving') {
      t.savePath = op.to
      w.log(2, `Successfully moved torrent. Torrent: "${t.name}". Destination: "${op.to}"`, now * 1000)
    } else {
      if (op.wipe) {
        // The files were gone: start over.
        for (const f of t.files) f.done = 0
        t.missing = false
        t.completionOn = -1
      }
      if (op.thenStop) t.mode = 'stopped'
    }
  }
  if (!t.hasMetadata && t.mode !== 'stopped' && !t.queued && now >= t.metaAt) {
    receiveMetadata(t)
    w.log(2, `Metadata received. Torrent: "${t.name}"`, now * 1000)
    if (t.stopCondition === 'MetadataReceived') t.mode = 'stopped'
    else if (t.stopCondition === 'FilesChecked') w.check(t, { thenStop: true })
  }
}

/** The alternative-speed scheduler switches the turtle at the edges of its window (a manual toggle lasts till then). */
function scheduler(w: World, now: number): void {
  if (!prefBool(w.prefs, 'scheduler_enabled')) {
    w.scheduleOn = null
    return
  }
  const d = new Date(now * 1000)
  const m = d.getHours() * 60 + d.getMinutes()
  const from = prefNum(w.prefs, 'schedule_from_hour', 8) * 60 + prefNum(w.prefs, 'schedule_from_min', 0)
  const to = prefNum(w.prefs, 'schedule_to_hour', 20) * 60 + prefNum(w.prefs, 'schedule_to_min', 0)
  const days = prefNum(w.prefs, 'scheduler_days', 0)
  const wd = (d.getDay() + 6) % 7 // Monday = 0
  const dayOk = days === 0 || (days === 1 && wd < 5) || (days === 2 && wd >= 5) || days - 3 === wd
  const on = dayOk && (from <= to ? m >= from && m < to : m >= from || m < to)
  if (on !== w.scheduleOn) {
    w.scheduleOn = on
    w.altSpeed = on
  }
}

/** Keeps the queue to exactly the unfinished torrents (new ones at the end). */
function syncQueue(w: World): void {
  const inQueue = new Set<string>()
  w.queue = w.queue.filter((hash) => {
    const t = w.torrents.get(hash)
    const keep = !!t && !isComplete(t) && !inQueue.has(hash)
    if (keep) inQueue.add(hash)
    return keep
  })
  for (const t of w.torrents.values()) if (!isComplete(t) && !inQueue.has(t.hash)) w.queue.push(t.hash)
}

const limit = (n: number): number => (n < 0 ? Infinity : n)

/**
 * qBittorrent's queueing: started (not forced) downloads by queue position, seeds by rank, up to the active
 * download / upload / total limits; the rest wait as queuedDL / queuedUP.
 */
function applyQueue(w: World): void {
  const eligible = (t: MockTorrent) => t.mode === 'auto' && !t.op && !t.error && !t.missing
  if (!w.queueingEnabled()) {
    for (const t of w.torrents.values()) t.queued = false
    return
  }
  const maxDl = limit(prefNum(w.prefs, 'max_active_downloads', 3))
  const maxUp = limit(prefNum(w.prefs, 'max_active_uploads', 3))
  const maxAll = limit(prefNum(w.prefs, 'max_active_torrents', 5))
  const slowOff = prefBool(w.prefs, 'dont_count_slow_torrents')
  const slowDl = prefNum(w.prefs, 'slow_torrent_dl_rate_threshold', 2) * 1024
  const slowUl = prefNum(w.prefs, 'slow_torrent_ul_rate_threshold', 2) * 1024
  let dl = 0
  let up = 0
  for (const t of w.torrents.values()) if (!eligible(t)) t.queued = false
  for (const hash of w.queue) {
    const t = w.torrents.get(hash)
    if (!t || !eligible(t)) continue
    // A slow torrent that is already running keeps its slot without taking one.
    if (slowOff && !t.queued && t.hasMetadata && t.dlspeed < slowDl && t.upspeed < slowUl && t.timeActive > 60) continue
    if (dl < maxDl && dl + up < maxAll) {
      t.queued = false
      dl++
    } else t.queued = true
  }
  const seeds = [...w.torrents.values()].filter((t) => isComplete(t) && eligible(t)).sort((a, b) => b.seedRank - a.seedRank)
  for (const t of seeds) {
    if (slowOff && !t.queued && t.upspeed < slowUl && t.timeActive > 60) continue
    if (up < maxUp && dl + up < maxAll) {
      t.queued = false
      up++
    } else t.queued = true
  }
}

interface Flow {
  t: MockTorrent
  dl: number
  ul: number
  sources: Set<string>
  sinks: Set<string>
  peers: ReturnType<typeof connectedPeers>
}

/** Speeds, data and per-peer figures for one step. */
function transfer(w: World, now: number, h: number): void {
  const perTorrent = prefNum(w.prefs, 'max_connec_per_torrent', 100)
  const off = w.peerSourcesOff()
  const flows: Flow[] = []
  const i2p = prefBool(w.prefs, 'i2p_enabled')
  for (const t of w.torrents.values()) {
    if (!isRunning(t) || w.sessionPaused) {
      t.dlspeed = 0
      t.upspeed = 0
      t.live.clear()
      continue
    }
    const peers = connectedPeers(t, now, perTorrent < 0 ? 500 : perTorrent, w.banned, off, i2p)
    const complete = isComplete(t)
    const want = wantedSize(t)
    const ours = want > 0 ? wantedDone(t) / want : 1
    const sources = new Set<string>()
    const sinks = new Set<string>()
    for (const p of peers) {
      const pp = peerProgress(p, now, t.swarm.maxProgress)
      if (!complete && (p.seed || pp > ours + 0.005)) sources.add(peerKey(p))
      if (!p.seed && pp < 0.999) sinks.add(peerKey(p))
    }
    let dl = 0
    if (t.hasMetadata && !complete && (t.swarm.maxProgress >= 1 || ours < t.swarm.maxProgress - 1e-4)) {
      if (sources.size) dl = t.baseDl * (0.12 + 0.88 * wave(now, t.seed)) * Math.min(1, 0.35 + sources.size / 10)
      // Web seeds (HTTP mirrors) help when they exist.
      if (t.webSeeds.length) dl += 160 * 1024 * wave(now, t.seed ^ 0x3b)
    }
    let ul = 0
    if (sinks.size && t.hasMetadata && wantedDone(t) > 0) {
      ul = t.baseUl * (0.05 + 0.95 * wave(now, t.seed ^ 0xabc)) * Math.min(1, sinks.size / 4)
      if (t.superSeeding) ul *= 0.6
    }
    if (t.dlLimit > 0) dl = Math.min(dl, t.dlLimit)
    if (t.upLimit > 0) ul = Math.min(ul, t.upLimit)
    flows.push({ t, dl, ul, sources, sinks, peers })
  }
  // Global limits share the bandwidth in proportion.
  const scale = (total: number, cap: number) => (cap > 0 && total > cap ? cap / total : 1)
  const dlScale = scale(flows.reduce((n, f) => n + f.dl, 0), w.dlLimit())
  const ulScale = scale(flows.reduce((n, f) => n + f.ul, 0), w.upLimit())

  for (const f of flows) {
    const t = f.t
    const wasComplete = isComplete(t)
    const remaining = wantedSize(t) - wantedDone(t)
    const got = Math.min(f.dl * dlScale * h, Math.max(0, remaining))
    if (got > 0) {
      distribute(t, got)
      const raw = got * 1.008
      t.downloaded += raw
      t.downloadedSession += raw
      t.wasted += got * 0.0015
      w.sessionDl += raw
      w.sessionWasted += got * 0.0015
    }
    const sent = f.ul * ulScale * h
    t.uploaded += sent
    t.uploadedSession += sent
    w.sessionUl += sent
    t.dlspeed = Math.round(got / h)
    t.upspeed = Math.round(sent / h)

    const dlw = f.peers.filter((p) => f.sources.has(peerKey(p))).reduce((n, p) => n + p.weight, 0)
    const ulw = f.peers.filter((p) => f.sinks.has(peerKey(p))).reduce((n, p) => n + p.weight, 0)
    const keep = new Set<string>()
    for (const p of f.peers) {
      const key = peerKey(p)
      keep.add(key)
      const live = t.live.get(key) ?? { downloaded: 0, uploaded: 0, dlspeed: 0, upspeed: 0 }
      live.dlspeed = f.sources.has(key) && dlw > 0 ? Math.round((t.dlspeed * p.weight) / dlw) : 0
      live.upspeed = f.sinks.has(key) && ulw > 0 ? Math.round((t.upspeed * p.weight) / ulw) : 0
      live.downloaded += live.dlspeed * h
      live.uploaded += live.upspeed * h
      t.live.set(key, live)
    }
    for (const key of [...t.live.keys()]) if (!keep.has(key)) t.live.delete(key)

    t.timeActive += h
    if (isComplete(t)) t.seedingTime += h
    if (t.dlspeed > 0 || t.upspeed > 0) {
      t.lastActivity = Math.floor(now)
      t.inactiveFor = 0
    } else t.inactiveFor += h
    if (isComplete(t) || f.peers.some((p) => p.seed)) t.seenComplete = Math.floor(now)

    if (!wasComplete && isComplete(t)) {
      t.completionOn = Math.floor(now)
      t.seedRank = now
      w.log(1, `Torrent download finished. Torrent: "${t.name}"`, now * 1000)
    }
  }
}

/**
 * Ratio, seeding time and inactive seeding time limits in force (the torrent's own, else its category's, else the
 * global ones), any or all of them by the mode, and their action — SessionImpl::processTorrentShareLimits. Forced
 * torrents are left alone.
 */
function shareLimits(w: World, t: MockTorrent, now: number): void {
  if (!isComplete(t) || t.mode !== 'auto' || t.op || t.error || t.missing) return
  const l = w.effectiveShareLimits(t)
  if (l.ratioLimit < 0 && l.seedingTimeLimit < 0 && l.inactiveSeedingTimeLimit < 0) return
  const hit = {
    ratio: l.ratioLimit >= 0 && ratioOf(t) >= l.ratioLimit,
    seeding: l.seedingTimeLimit >= 0 && t.seedingTime / 60 >= l.seedingTimeLimit,
    inactive: l.inactiveSeedingTimeLimit >= 0 && t.inactiveFor / 60 >= l.inactiveSeedingTimeLimit,
  }
  const all = (l.ratioLimit < 0 || hit.ratio) && (l.seedingTimeLimit < 0 || hit.seeding) && (l.inactiveSeedingTimeLimit < 0 || hit.inactive)
  const reached = l.shareLimitsMode === 'MatchAll' ? all : hit.ratio || hit.seeding || hit.inactive
  if (!reached) return
  const at = now * 1000
  const act = l.shareLimitAction
  if (!atLeast(w.profile, API_SHARE_ACTION)) {
    // The 5.0 wording.
    const reason = hit.ratio ? 'ratio' : hit.seeding ? 'seeding time' : 'inactive seeding time'
    const what = act === 'Remove' || act === 'RemoveWithContent' ? 'Removing torrent' : act === 'EnableSuperSeeding' ? 'Enabling super seeding' : 'Stopping torrent'
    if (act !== 'EnableSuperSeeding' || !t.superSeeding) w.log(1, `Torrent reached the share limit (${reason}). ${what}. Torrent: "${t.name}"`, at)
  }
  const why =
    l.shareLimitsMode === 'MatchAll'
      ? 'Torrent reached the share limit(s).'
      : hit.ratio
        ? 'Torrent reached the share ratio limit.'
        : hit.seeding
          ? 'Torrent reached the seeding time limit.'
          : 'Torrent reached the inactive seeding time limit.'
  const say = (what: string) => {
    if (atLeast(w.profile, API_SHARE_ACTION)) w.log(1, `${why} ${what} Torrent: "${t.name}".`, at)
  }
  if (act === 'Remove' || act === 'RemoveWithContent') {
    say(act === 'Remove' ? 'Removing torrent.' : 'Removing torrent and deleting its content.')
    w.remove(t.hash, act === 'RemoveWithContent')
  } else if (act === 'EnableSuperSeeding') {
    if (!t.superSeeding) {
      t.superSeeding = true
      say('Super seeding enabled.')
    }
  } else {
    t.mode = 'stopped'
    t.live.clear()
    resetTrackers(t)
    say('Torrent stopped.')
  }
}
