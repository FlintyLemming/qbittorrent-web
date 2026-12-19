/**
 * torrents/* actions on torrents: start/stop (pause/resume before 5.0), delete, checks, queue, flags, limits,
 * locations, renames, file priorities, trackers, peers and web seeds, with qBittorrent's 400/404/409 answers.
 */
import { addRoute } from './api-add'
import { trackerHealth } from './data'
import { makeTracker } from './factory'
import { shareLimitActionOf, shareLimitsModeOf } from './api-add'
import { badRequest, conflict, json, noContent, notFound, ok, type Reply } from './http'
import type { FilePriority, MockTorrent, RunMode } from './model'
import { manualPeer } from './peers'
import { prefBool } from './prefs'
import { action, type Ctx, type Routes } from './route'
import { checkSavePath, inFolder, isUrl, isWebSeed, needMetadata, nowSec, one, parsePeer, selected, validRelPath, validTag } from './select'
import type { World } from './state'
import { isComplete, MAX_RATIO, resetTrackers } from './torrent'
import { API_5_1, API_NO_CONTENT, API_SET_COMMENT, API_SHARE_ACTION, API_SHARE_MODE, API_TRACKER_ENDPOINTS, atLeast } from './version'

/** Web API 2.11.9: addTrackers / removeTrackers take several hashes ("h1|h2") or "all" in `hash`. */
const API_TRACKERS_MANY = '2.11.9'

/** QUrl::fromPercentEncoding: %XX decoded, anything malformed left as it is. */
const percentDecoded = (s: string): string => {
  try {
    return decodeURIComponent(s)
  } catch {
    return s
  }
}

/** The answer of an action that sets no result: 200 before Web API 2.11.8, 204 No Content since. */
const empty = (c: Ctx): Reply => (atLeast(c.w.profile, API_NO_CONTENT) ? noContent() : ok())


/**
 * qBittorrent's Torrent::start(mode): a stopped (or failed) torrent starts and announces; a running one only switches
 * between queued ("auto") and forced. torrents/start and setForceStart both come here — so setForceStart value=false
 * starts a stopped torrent too, as the real server does. Missing files get looked for again (a recheck).
 */
function startTorrent(w: World, t: MockTorrent, mode: Exclude<RunMode, 'stopped'>, nowMs: number): void {
  const now = nowMs / 1000
  const wasStopped = t.mode === 'stopped' || !!t.error
  t.mode = mode
  if (t.missing && t.op?.kind !== 'moving') w.check(t, { thenStop: false })
  if (!wasStopped) return
  t.error = null
  if (!t.hasMetadata && Number.isFinite(t.metaAt)) t.metaAt = Math.max(t.metaAt, now + 3)
  for (const tr of t.trackers) {
    tr.contacted = false
    tr.updatingUntil = now + 1.5
  }
  t.nextAnnounce = now + 1800
  if (t.op?.kind === 'checking') t.op.thenStop = false
  w.log(1, `${w.profile.legacy ? 'Torrent resumed' : 'Torrent started'}. Torrent: "${t.name}"`, nowMs)
}

function start(c: Ctx): Reply {
  for (const t of selected(c)) startTorrent(c.w, t, 'auto', c.now)
  return ok()
}

function stop(c: Ctx): Reply {
  for (const t of selected(c)) {
    if (t.op?.kind === 'checking') t.op.thenStop = true
    if (t.mode === 'stopped') continue
    t.mode = 'stopped'
    t.live.clear()
    resetTrackers(t)
    c.w.log(1, `${c.w.profile.legacy ? 'Torrent paused' : 'Torrent stopped'}. Torrent: "${t.name}"`, c.now)
  }
  return ok()
}

/** Seeding minutes qBittorrent accepts at most (a year). */
const MAX_SEEDING_MINUTES = 525_600

/** A share limit as Torrent::setRatioLimit and friends store it: below -2 means none (-1), capped at `max`. */
const shareLimit = (v: number, max: number): number => (v < -2 ? -1 : Math.min(v, max))

function needQueueing(w: World): void {
  if (!w.queueingEnabled()) throw conflict('Torrent queueing must be enabled')
}

/** Queue moves: each selected torrent one step up or down, or all of them to the top or bottom (keeping their order). */
export function moveInQueue(queue: string[], picked: ReadonlySet<string>, how: 'up' | 'down' | 'top' | 'bottom'): string[] {
  const q = [...queue]
  if (how === 'top' || how === 'bottom') {
    const sel = q.filter((h) => picked.has(h))
    const rest = q.filter((h) => !picked.has(h))
    return how === 'top' ? [...sel, ...rest] : [...rest, ...sel]
  }
  if (how === 'up') {
    for (let i = 1; i < q.length; i++) if (picked.has(q[i]!) && !picked.has(q[i - 1]!)) [q[i - 1], q[i]] = [q[i]!, q[i - 1]!]
  } else {
    for (let i = q.length - 2; i >= 0; i--) if (picked.has(q[i]!) && !picked.has(q[i + 1]!)) [q[i + 1], q[i]] = [q[i]!, q[i + 1]!]
  }
  return q
}

/** editTracker before Web API 2.13: origUrl → newUrl. */
function editTrackerOld(c: Ctx): Reply {
  const t = one(c)
  const from = c.p.need('origUrl')
  const to = c.p.need('newUrl').trim()
  if (!isUrl(to)) throw badRequest('New tracker URL is invalid')
  const tr = t.trackers.find((x) => x.url === from)
  if (!tr) throw conflict('Tracker not found')
  if (from === to) return empty(c)
  if (t.trackers.some((x) => x.url === to)) throw conflict('New tracker URL already exists')
  Object.assign(tr, trackerHealth(to), { url: to, contacted: false, updatingUntil: nowSec(c) + 2 })
  return empty(c)
}

/**
 * editTracker since Web API 2.13 (TorrentsController::editTrackerAction): `url` names the tracker, `newUrl` and/or
 * `tier` (0–255) change it; 204 on success, also when nothing changes. A change makes the torrent announce again.
 */
function editTracker(c: Ctx): Reply {
  const hash = c.p.need('hash')
  const origUrl = c.p.need('url')
  const t = c.w.torrents.get(hash.trim().toLowerCase())
  if (!t) throw notFound()
  const newUrlParam = c.p.get('newUrl')
  const tierParam = c.p.get('tier')
  if (newUrlParam === undefined && tierParam === undefined) throw badRequest('Must specify at least one of [newUrl, tier]')
  let newTier: number | undefined
  if (tierParam !== undefined) {
    if (!/^\s*[+-]?\d+\s*$/.test(tierParam)) throw badRequest('tier must be an integer')
    newTier = Number(tierParam)
    if (newTier < 0 || newTier > 255) throw badRequest('tier must be between 0 and 255')
  }
  let newUrl: string | undefined
  if (newUrlParam !== undefined) {
    if (!isUrl(newUrlParam.trim())) throw badRequest('New tracker URL is invalid')
    if (newUrlParam.trim() !== origUrl) newUrl = newUrlParam.trim()
  }
  if (newUrl === undefined && newTier === undefined) return noContent()
  if (newUrl !== undefined && t.trackers.some((x) => x.url === newUrl)) throw conflict('New tracker URL already exists')
  const tr = t.trackers.find((x) => x.url === origUrl)
  if (!tr) throw conflict('Tracker not found')
  if (newUrl === undefined && tr.tier === newTier) return noContent()
  const now = nowSec(c)
  if (newUrl !== undefined) Object.assign(tr, trackerHealth(newUrl), { url: newUrl, contacted: false })
  if (newTier !== undefined) tr.tier = newTier
  // forceReannounce()
  if (t.mode !== 'stopped') {
    t.nextAnnounce = now + 1800
    for (const x of t.trackers) x.updatingUntil = now + 2
  }
  return noContent()
}

const queueMove = (how: 'up' | 'down' | 'top' | 'bottom') =>
  action((c) => {
    needQueueing(c.w)
    const picked = new Set(selected(c).map((t) => t.hash))
    c.w.queue = moveInQueue(c.w.queue, picked, how)
    return ok()
  })

export const torrentActionRoutes: Routes = {
  'torrents/add': addRoute,
  'torrents/start': action(start, { since: '2.11.0' }),
  'torrents/stop': action(stop, { since: '2.11.0' }),
  'torrents/resume': action(start, { until: '2.11.0' }),
  'torrents/pause': action(stop, { until: '2.11.0' }),
  'torrents/delete': action((c) => {
    const list = selected(c)
    const del = c.p.needBool('deleteFiles')
    for (const t of list) c.w.remove(t.hash, del)
    return ok()
  }),
  'torrents/recheck': action((c) => {
    for (const t of selected(c)) if (t.hasMetadata && t.op?.kind !== 'moving') c.w.check(t)
    return ok()
  }),
  'torrents/reannounce': action((c) => {
    const now = nowSec(c)
    // 2.11.10: `urls` names the trackers to reannounce to (all of them otherwise).
    const urls = atLeast(c.w.profile, '2.11.10') ? new Set(c.p.list('urls', '|').map(percentDecoded)) : new Set<string>()
    for (const t of selected(c)) {
      if (t.mode === 'stopped') continue
      if (!urls.size) t.nextAnnounce = now + 1800
      for (const tr of t.trackers) if (!urls.size || urls.has(tr.url)) tr.updatingUntil = now + 2
    }
    return ok()
  }),
  'torrents/setForceStart': action((c) => {
    const value = c.p.needBool('value')
    for (const t of selected(c)) startTorrent(c.w, t, value ? 'forced' : 'auto', c.now)
    return ok()
  }),
  'torrents/setSuperSeeding': action((c) => {
    const value = c.p.needBool('value')
    for (const t of selected(c)) if (isComplete(t) || !value) t.superSeeding = value
    return ok()
  }),
  'torrents/setAutoManagement': action((c) => {
    const enable = c.p.needBool('enable')
    for (const t of selected(c)) {
      t.autoTmm = enable
      if (enable) c.w.relocateAuto(t)
    }
    return ok()
  }),
  'torrents/toggleSequentialDownload': action((c) => {
    for (const t of selected(c)) t.seqDl = !t.seqDl
    return ok()
  }),
  'torrents/toggleFirstLastPiecePrio': action((c) => {
    for (const t of selected(c)) t.firstLastPiecePrio = !t.firstLastPiecePrio
    return ok()
  }),
  'torrents/increasePrio': queueMove('up'),
  'torrents/decreasePrio': queueMove('down'),
  'torrents/topPrio': queueMove('top'),
  'torrents/bottomPrio': queueMove('bottom'),
  'torrents/setCategory': action((c) => {
    const list = selected(c)
    const category = c.p.need('category').trim()
    if (category && !c.w.categories.has(category)) throw conflict('Incorrect category name')
    for (const t of list) {
      if (t.category === category) continue
      t.category = category
      // "When Torrent Category changed": relocate (default) or switch to manual management.
      if (t.autoTmm) {
        if (prefBool(c.w.prefs, 'torrent_changed_tmm_enabled')) c.w.relocateAuto(t)
        else t.autoTmm = false
      }
    }
    return ok()
  }),
  'torrents/addTags': action((c) => {
    const list = selected(c)
    // Invalid names are skipped silently, as qBittorrent does.
    const tags = c.p.list('tags', ',').filter(validTag)
    c.w.ensureTags(tags)
    for (const t of list) for (const tag of tags) t.tags.add(tag)
    return ok()
  }),
  'torrents/removeTags': action((c) => {
    const list = selected(c)
    const tags = c.p.list('tags', ',')
    for (const t of list) {
      if (!tags.length) t.tags.clear()
      else for (const tag of tags) t.tags.delete(tag)
    }
    return ok()
  }),
  'torrents/setDownloadLimit': action((c) => {
    const list = selected(c)
    const limit = Math.max(0, Math.round(c.p.needNum('limit')))
    for (const t of list) t.dlLimit = limit
    return ok()
  }),
  'torrents/setUploadLimit': action((c) => {
    const list = selected(c)
    const limit = Math.max(0, Math.round(c.p.needNum('limit')))
    for (const t of list) t.upLimit = limit
    return ok()
  }),
  'torrents/setShareLimits': action((c) => {
    const list = selected(c)
    const ratio = c.p.needNum('ratioLimit')
    const seeding = c.p.needNum('seedingTimeLimit')
    // Required since inactive seeding limits exist (4.6); older servers did not know the parameter.
    const inactive = atLeast(c.w.profile, '2.9.2') ? c.p.needNum('inactiveSeedingTimeLimit') : (c.p.num('inactiveSeedingTimeLimit') ?? -2)
    // 2.12 requires the action and 2.15.3 the mode; a value it does not know is "Default", as Utils::String::toEnum does.
    const act = atLeast(c.w.profile, API_SHARE_ACTION) ? shareLimitActionOf(c.p.need('shareLimitAction')) : undefined
    const mode = atLeast(c.w.profile, API_SHARE_MODE) ? shareLimitsModeOf(c.p.need('shareLimitsMode')) : undefined
    for (const t of list) {
      t.ratioLimit = shareLimit(ratio, MAX_RATIO)
      if (t.ratioLimit >= 0) t.ratioLimit = Math.round(t.ratioLimit * 100) / 100
      t.seedingTimeLimit = Math.round(shareLimit(seeding, MAX_SEEDING_MINUTES))
      t.inactiveSeedingTimeLimit = Math.round(shareLimit(inactive, MAX_SEEDING_MINUTES))
      if (act) t.shareLimitAction = act
      if (mode) t.shareLimitsMode = mode
    }
    return ok()
  }),
  'torrents/setLocation': action((c) => {
    const list = selected(c)
    const location = checkSavePath(c.p.need('location'), 'move')
    for (const t of list) {
      t.autoTmm = false
      c.w.moveTo(t, location)
    }
    return ok()
  }),
  'torrents/setSavePath': action((c) => {
    const list = selected(c, 'id')
    const path = checkSavePath(c.p.need('path'), 'set')
    for (const t of list) {
      if (t.autoTmm) continue
      c.w.moveTo(t, path)
    }
    return ok()
  }),
  'torrents/setDownloadPath': action((c) => {
    const list = selected(c, 'id')
    const raw = c.p.need('path').trim()
    const path = raw ? checkSavePath(raw, 'set') : ''
    for (const t of list) if (!t.autoTmm) t.downloadPath = path
    return ok()
  }),
  'torrents/rename': action((c) => {
    // The name is checked before the torrent is looked up; line breaks become spaces.
    const name = c.p.need('name').trim()
    if (!name) throw conflict('Incorrect torrent name')
    one(c).name = name.replace(/\r?\n|\r/g, ' ')
    return ok()
  }),
  'torrents/renameFile': action((c) => {
    const t = one(c)
    needMetadata(t)
    const from = c.p.need('oldPath')
    const to = c.p.need('newPath').trim()
    if (!validRelPath(to)) throw conflict('The new path is invalid')
    const file = t.files.find((f) => f.path === from)
    if (!file) throw conflict(`The file "${from}" does not exist in the torrent`)
    if (from === to) return ok()
    if (t.files.some((f) => f.path === to) || inFolder(t, to).length) throw conflict(`The file "${to}" already exists in the torrent`)
    file.path = to
    return ok()
  }),
  'torrents/renameFolder': action((c) => {
    const t = one(c)
    needMetadata(t)
    const from = c.p.need('oldPath').replace(/\/+$/, '')
    const to = c.p.need('newPath').trim().replace(/\/+$/, '')
    if (!validRelPath(to)) throw conflict('The new path is invalid')
    const files = inFolder(t, from)
    if (!files.length) throw conflict(`The folder "${from}" does not exist in the torrent`)
    if (from === to) return ok()
    if (to.startsWith(from + '/')) throw conflict('Cannot move a folder into itself')
    if (inFolder(t, to).length || t.files.some((f) => f.path === to)) throw conflict(`The folder "${to}" already exists in the torrent`)
    for (const f of files) f.path = to + f.path.slice(from.length)
    return ok()
  }),
  'torrents/filePrio': action((c) => {
    const t = one(c)
    const prio = Number(c.p.need('priority'))
    if (![0, 1, 6, 7].includes(prio)) throw badRequest('Priority is not valid')
    needMetadata(t)
    const ids = c.p.need('id').split('|')
    const idx: number[] = []
    for (const s of ids) {
      const n = Number(s)
      if (!/^\d+$/.test(s.trim())) throw conflict('File IDs must be integers')
      if (n >= t.files.length) throw conflict(`File ID is not valid: ${s}`)
      idx.push(n)
    }
    for (const i of idx) t.files[i]!.priority = prio as FilePriority
    return ok()
  }),

  'torrents/addTrackers': action((c) => {
    const many = atLeast(c.w.profile, API_TRACKERS_MANY)
    const list = many ? selected(c, 'hash') : [one(c)]
    const lines = c.p.need('urls').split(/\r?\n/)
    const now = nowSec(c)
    for (const t of list) {
      let tier = t.trackers.reduce((n, tr) => Math.max(n, tr.tier), -1) + 1
      let blank = false
      for (const line of lines) {
        const url = line.trim()
        if (!url) {
          // A blank line starts the next tier.
          if (!blank) tier++
          blank = true
          continue
        }
        blank = false
        if (!isUrl(url) || t.trackers.some((tr) => tr.url === url)) continue
        t.trackers.push(makeTracker(url, tier, 0.7, now + 2))
      }
    }
    return empty(c)
  }),
  'torrents/editTracker': action((c) => (atLeast(c.w.profile, API_TRACKER_ENDPOINTS) ? editTracker(c) : editTrackerOld(c))),
  'torrents/removeTrackers': action((c) => {
    const many = atLeast(c.w.profile, API_TRACKERS_MANY)
    const hash = c.p.need('hash')
    const list = many ? (hash.trim() === '*' ? [...c.w.torrents.values()] : selected(c, 'hash')) : [one(c)]
    const urls = new Set(c.p.list('urls', '|').map((u) => (many ? percentDecoded(u) : u)))
    for (const t of list) {
      const before = t.trackers.length
      t.trackers = t.trackers.filter((tr) => !urls.has(tr.url))
      // What is left announces again (unless the torrent is stopped).
      if (t.trackers.length !== before && t.mode !== 'stopped') for (const tr of t.trackers) tr.updatingUntil = nowSec(c) + 1.5
    }
    return empty(c)
  }),
  'torrents/addPeers': action((c) => {
    const list = selected(c)
    // Unparsable entries are skipped; only a list with none that parse is an error.
    const peers = c.p.list('peers', '|').flatMap((s) => parsePeer(s) ?? [])
    if (!peers.length) throw badRequest('No valid peers were specified')
    const result: Record<string, { added: number; failed: number }> = {}
    for (const t of list) {
      let added = 0
      for (const { ip, port } of peers) {
        if (t.extraPeers.some((p) => p.ip === ip && p.port === port)) continue
        t.extraPeers.push(manualPeer(ip, port))
        added++
      }
      result[t.hash] = { added, failed: peers.length - added }
    }
    return json(result)
  }),
  // Web seed editing and setTags came with qBittorrent 5.1.
  'torrents/addWebSeeds': action(
    (c) => {
      const t = one(c)
      const urls = c.p.list('urls', '|')
      for (const u of urls) if (!isWebSeed(u)) throw badRequest(`"${u}" is not a valid URL`)
      for (const u of urls) if (!t.webSeeds.includes(u)) t.webSeeds.push(u)
      return ok()
    },
    { since: API_5_1 },
  ),
  'torrents/editWebSeed': action((c) => {
    const t = one(c)
    const from = c.p.need('origUrl')
    const to = c.p.need('newUrl').trim()
    if (!isWebSeed(to)) throw badRequest(`"${to}" is not a valid URL`)
    const i = t.webSeeds.indexOf(from)
    if (i < 0) throw conflict(`"${from}" is not an existing URL`)
    if (from !== to && t.webSeeds.includes(to)) throw conflict(`"${to}" already exists`)
    t.webSeeds[i] = to
    return ok()
  }, { since: API_5_1 }),
  'torrents/removeWebSeeds': action(
    (c) => {
      const t = one(c)
      const urls = new Set(c.p.list('urls', '|'))
      t.webSeeds = t.webSeeds.filter((u) => !urls.has(u))
      return ok()
    },
    { since: API_5_1 },
  ),
  'torrents/setTags': action(
    (c) => {
      const list = selected(c)
      const tags = c.p.list('tags', ',').filter(validTag)
      c.w.ensureTags(tags)
      for (const t of list) t.tags = new Set(tags)
      return empty(c)
    },
    { since: API_5_1 },
  ),
  'torrents/setComment': action(
    (c) => {
      const list = selected(c)
      const comment = c.p.need('comment').trim()
      for (const t of list) t.comment = comment
      return empty(c)
    },
    { since: API_SET_COMMENT },
  ),

}
