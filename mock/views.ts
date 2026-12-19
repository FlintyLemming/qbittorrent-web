/**
 * What the API answers, derived from the world: torrent objects (torrents/info, sync/maindata), properties, trackers,
 * files, peers, server state. Field sets follow qBittorrent 5.3 (Web API 2.16.2); older versions leave out what they
 * did not have yet (version.ts names the version of each change).
 */
import { keyed, type Json, type JsonObject, type MainSnapshot, type PeersSnapshot } from './diff'
import type { MockTorrent, MockTracker } from './model'
import { connectedPeers, peerFlags, peerHostName, peerKey, peerProgress } from './peers'
import { prefBool, prefNum } from './prefs'
import { fnv1a, wave } from './random'
import type { World } from './state'
import {
  API_ALWAYS_SUBCATEGORIES,
  API_ANNOUNCE_FLAGS,
  API_CATEGORY_NULL_PATH,
  API_PEER_HOST_NAMES,
  API_SEED_MODE,
  API_SESSION_PAUSE,
  API_SHARE_ACTION,
  API_SHARE_MODE,
  API_TRACKER_ENDPOINTS,
  atLeast,
} from './version'
import {
  fileRanges,
  isComplete,
  isRunning,
  MAX_ETA,
  magnetUri,
  MAX_RATIO,
  pieceCount,
  pieceStates,
  progressOf,
  ratioOf,
  stateOf,
  totalSize,
  wantedDone,
  wantedSize,
} from './torrent'

const round = (n: number, digits: number): number => {
  const f = 10 ** digits
  return Math.round(n * f) / f
}

/** The state name for the emulated version (4.x says paused where 5.0 says stopped). */
export function stateName(w: World, t: MockTorrent): string {
  const s = stateOf(t)
  if (!w.profile.legacy) return s
  return s === 'stoppedDL' ? 'pausedDL' : s === 'stoppedUP' ? 'pausedUP' : s
}

/** The simulation time the views describe (the last tick). */
const simNow = (w: World): number => w.lastTick / 1000

/** std::chrono::months: an average Gregorian month, what qBittorrent's popularity divides active time by. */
const MONTH = 2_629_746

/** Share ratio per month active (qBittorrent 5.0's "popularity"). */
const popularityOf = (t: MockTorrent): number => {
  const months = t.timeActive / MONTH
  return months > 0 ? round(ratioOf(t) / months, 4) : 0
}

/** torrents/info fields qBittorrent 4.6 does not have yet. */
const ADDED_IN_5_0 = ['popularity', 'has_metadata', 'private', 'comment', 'reannounce', 'root_path']

/** Peers connected right now: none while the torrent does not run or the session is paused. */
function peersNow(w: World, t: MockTorrent, now: number) {
  if (!isRunning(t) || w.sessionPaused) return []
  const lim = prefNum(w.prefs, 'max_connec_per_torrent', 100)
  return connectedPeers(t, now, lim < 0 ? 500 : lim, w.banned, w.peerSourcesOff(), prefBool(w.prefs, 'i2p_enabled'))
}

function etaOf(w: World, t: MockTorrent): number {
  if (!isRunning(t) || !t.hasMetadata) return MAX_ETA
  if (!isComplete(t)) {
    if (t.dlspeed <= 0) return MAX_ETA
    return Math.min(MAX_ETA, Math.ceil((wantedSize(t) - wantedDone(t)) / t.dlspeed))
  }
  const limits = w.effectiveShareLimits(t)
  const ratioLimit = limits.ratioLimit
  const seedLimit = limits.seedingTimeLimit
  let eta = MAX_ETA
  if (ratioLimit >= 0 && t.upspeed > 0) eta = Math.min(eta, Math.max(0, (ratioLimit * Math.max(t.downloaded, wantedDone(t)) - t.uploaded) / t.upspeed))
  if (seedLimit >= 0) eta = Math.min(eta, Math.max(0, seedLimit * 60 - t.seedingTime))
  return Math.round(eta)
}

/** The tracker the torrent announces to: the first that works. */
const currentTracker = (t: MockTorrent): string => t.trackers.find((tr) => !tr.failure)?.url ?? ''

/** One torrent as torrents/info and sync/maindata describe it. */
export function torrentJson(w: World, t: MockTorrent): JsonObject {
  const now = simNow(w)
  const complete = isComplete(t)
  const peers = peersNow(w, t, now)
  const seeds = peers.filter((p) => p.seed || peerProgress(p, now, t.swarm.maxProgress) >= 0.999).length
  const leechers = peers.length - seeds
  const avgLeech = leechers ? peers.filter((p) => !p.seed).reduce((n, p) => n + peerProgress(p, now, t.swarm.maxProgress), 0) / leechers : 0
  const ratio = ratioOf(t)
  const limits = w.effectiveShareLimits(t)
  // Scrape figures move a little, at most once per ten-minute announce window.
  const drift = (n: number, k: number) => Math.max(0, Math.round(n * (1 + 0.04 * Math.sin(Math.floor(now / 600) + k))))
  const out: JsonObject = {
    added_on: t.addedOn,
    amount_left: Math.max(0, Math.round(wantedSize(t) - wantedDone(t))),
    auto_tmm: t.autoTmm,
    availability: isRunning(t) && !complete && t.hasMetadata ? round(seeds + (t.swarm.maxProgress < 1 ? t.swarm.maxProgress : avgLeech), 3) : -1,
    category: t.category,
    comment: t.comment,
    completed: Math.round(wantedDone(t)),
    completion_on: t.completionOn,
    content_path: w.contentPath(t),
    dl_limit: t.dlLimit,
    dlspeed: t.dlspeed,
    download_path: t.downloadPath,
    downloaded: Math.round(t.downloaded),
    downloaded_session: Math.round(t.downloadedSession),
    eta: etaOf(w, t),
    f_l_piece_prio: t.firstLastPiecePrio,
    force_start: t.mode === 'forced',
    has_metadata: t.hasMetadata,
    inactive_seeding_time_limit: t.inactiveSeedingTimeLimit,
    infohash_v1: t.infohashV1,
    infohash_v2: t.infohashV2,
    last_activity: t.lastActivity,
    magnet_uri: magnetUri(t),
    max_inactive_seeding_time: limits.inactiveSeedingTimeLimit,
    max_ratio: limits.ratioLimit,
    max_seeding_time: limits.seedingTimeLimit,
    name: t.name,
    num_complete: drift(t.swarm.seeds, t.seed % 7),
    num_incomplete: drift(t.swarm.leechers, t.seed % 5),
    num_leechs: leechers,
    num_seeds: seeds,
    popularity: popularityOf(t),
    priority: w.queuePosition(t.hash),
    // Unknown until the metadata is there.
    private: t.hasMetadata ? t.private : null,
    progress: progressOf(t, now),
    ratio: round(ratio, 4),
    ratio_limit: t.ratioLimit,
    reannounce: isRunning(t) ? Math.max(0, Math.round(t.nextAnnounce - now)) : 0,
    root_path: w.rootPath(t),
    save_path: t.savePath,
    seeding_time: Math.floor(t.seedingTime),
    seeding_time_limit: t.seedingTimeLimit,
    seen_complete: t.seenComplete,
    seq_dl: t.seqDl,
    size: wantedSize(t),
    state: stateName(w, t),
    super_seeding: t.superSeeding,
    tags: [...t.tags].sort((a, b) => a.localeCompare(b)).join(', '),
    time_active: Math.floor(t.timeActive),
    total_size: totalSize(t),
    tracker: currentTracker(t),
    trackers_count: t.trackers.length,
    up_limit: t.upLimit,
    uploaded: Math.round(t.uploaded),
    uploaded_session: Math.round(t.uploadedSession),
    upspeed: t.upspeed,
  }
  if (w.profile.legacy) for (const k of ADDED_IN_5_0) delete out[k]
  if (atLeast(w.profile, API_SHARE_ACTION)) out.share_limit_action = t.shareLimitAction
  if (atLeast(w.profile, API_SHARE_MODE)) out.share_limits_mode = t.shareLimitsMode
  if (atLeast(w.profile, API_ANNOUNCE_FLAGS)) {
    // Properties torrents/info gained after 5.1 (PR #22753).
    const pieces = t.hasMetadata ? pieceStates(t, 0) : []
    Object.assign(out, {
      connections_count: peers.length,
      connections_limit: prefNum(w.prefs, 'max_connec_per_torrent', 100),
      created_by: t.createdBy,
      creation_date: t.creationDate,
      piece_size: t.hasMetadata ? t.pieceLength : 0,
      pieces_have: pieces.reduce((n, p) => n + (p === 2 ? 1 : 0), 0),
      pieces_num: pieceCount(t),
      total_wasted: Math.round(t.wasted),
    })
  }
  return out
}

/**
 * The announce problems sync/maindata reports per torrent (2.11.7+, SyncController addAnnounceStats): a working tracker
 * with a message, a tracker error, any other failure. Stopped torrents have none (their tracker status is reset).
 */
export function announceFlags(w: World, t: MockTorrent): JsonObject {
  let warning = false
  let error = false
  let other = false
  for (const tr of t.trackers) {
    const s = trackerState(w, t, tr)
    if (s.status === 2 && s.warning) warning = true
    else if (s.status === 5) error = true
    else if (s.status === 4 || s.status === 6) other = true
  }
  return { has_tracker_warning: warning, has_tracker_error: error, has_other_announce_error: other }
}

export function propertiesJson(w: World, t: MockTorrent): JsonObject {
  const now = simNow(w)
  const peers = peersNow(w, t, now)
  const seeds = peers.filter((p) => p.seed || peerProgress(p, now, t.swarm.maxProgress) >= 0.999).length
  const pieces = t.hasMetadata ? pieceStates(t, 0) : []
  const elapsed = Math.floor(t.timeActive)
  // Averages over the time spent downloading (active minus seeding) and active in all; -1 before any.
  const dlTime = Math.floor(t.timeActive - t.seedingTime)
  const ratio = ratioOf(t)
  const popularity = popularityOf(t)
  const out: JsonObject = {
    addition_date: t.addedOn,
    comment: t.comment,
    completion_date: t.completionOn,
    created_by: t.createdBy,
    creation_date: t.creationDate,
    dl_limit: t.dlLimit > 0 ? t.dlLimit : -1,
    dl_speed: t.dlspeed,
    dl_speed_avg: dlTime > 0 ? Math.round(t.downloaded / dlTime) : -1,
    download_path: t.downloadPath,
    eta: etaOf(w, t),
    has_metadata: t.hasMetadata,
    hash: t.hash,
    infohash_v1: t.infohashV1,
    infohash_v2: t.infohashV2,
    is_private: t.private,
    last_seen: t.seenComplete,
    name: t.name,
    nb_connections: peers.length,
    nb_connections_limit: prefNum(w.prefs, 'max_connec_per_torrent', 100),
    peers: peers.length - seeds,
    peers_total: t.swarm.leechers,
    piece_size: t.hasMetadata ? t.pieceLength : 0,
    pieces_have: pieces.filter((p) => p === 2).length,
    pieces_num: pieces.length,
    popularity: popularity > MAX_RATIO ? -1 : popularity,
    private: t.hasMetadata ? t.private : null,
    reannounce: isRunning(t) ? Math.max(0, Math.round(t.nextAnnounce - now)) : 0,
    save_path: t.savePath,
    seeding_time: Math.floor(t.seedingTime),
    seeds,
    seeds_total: t.swarm.seeds,
    share_ratio: ratio > MAX_RATIO ? -1 : round(ratio, 4),
    time_elapsed: elapsed,
    total_downloaded: Math.round(t.downloaded),
    total_downloaded_session: Math.round(t.downloadedSession),
    total_size: totalSize(t),
    total_uploaded: Math.round(t.uploaded),
    total_uploaded_session: Math.round(t.uploadedSession),
    total_wasted: Math.round(t.wasted),
    up_limit: t.upLimit > 0 ? t.upLimit : -1,
    up_speed: t.upspeed,
    up_speed_avg: elapsed > 0 ? Math.round(t.uploaded / elapsed) : -1,
  }
  // 4.6 already says is_private (and hash, name), but has no has_metadata, popularity or the nullable `private`.
  if (w.profile.legacy) for (const k of ['has_metadata', 'popularity', 'private']) delete out[k]
  return out
}

/** What a tracker says right now (Web API 2.13+ terms): status 1 not contacted, 2 working, 4/5/6 failing; updating aside. */
function trackerState(w: World, t: MockTorrent, tr: MockTracker): { status: 1 | 2 | 4 | 5 | 6; updating: boolean; msg: string; warning: boolean } {
  const now = simNow(w)
  if (!isRunning(t) || w.sessionPaused) return { status: 1, updating: false, msg: '', warning: false }
  const updating = tr.updatingUntil > now
  // Until its first answer a tracker is "not contacted"; later announces keep the last result while updating.
  if (updating && !tr.contacted) return { status: 1, updating, msg: '', warning: false }
  if (tr.failure) return { status: tr.failState, updating, msg: tr.failure, warning: false }
  return { status: 2, updating, msg: tr.warning ?? '', warning: !!tr.warning }
}

/** The local endpoints trackers are announced from: one per listening address (eth0's IPv4 and IPv6). */
const localEndpoints = (w: World): string[] => {
  const port = prefNum(w.prefs, 'listen_port', 6881)
  return [`192.168.1.20:${port}`, `[2001:db8:2c4e::20]:${port}`]
}

export function trackersJson(w: World, t: MockTorrent): JsonObject[] {
  const now = simNow(w)
  const running = isRunning(t) && !w.sessionPaused
  const peers = peersNow(w, t, now)
  // DHT, PeX and LSD say "working" whenever they are on for the torrent, stopped or not (as qBittorrent does).
  const special = (label: string, pref: string, source: 'dht' | 'pex' | 'lsd'): JsonObject => {
    const on = prefBool(w.prefs, pref) && !t.private
    const from = peers.filter((p) => p.source === source)
    const s = from.filter((p) => p.seed).length
    return {
      msg: t.private ? 'This torrent is private' : '',
      num_downloaded: 0,
      num_leeches: on ? from.length - s : 0,
      // qBittorrent leaves num_peers at 0 on these rows (seeds and leeches are counted).
      num_peers: 0,
      num_seeds: on ? s : 0,
      status: on ? 2 : 0,
      tier: -1,
      url: label,
    }
  }
  const rows: JsonObject[] = [special('** [DHT] **', 'dht', 'dht'), special('** [PeX] **', 'pex', 'pex'), special('** [LSD] **', 'lsd', 'lsd')]
  const modern = atLeast(w.profile, API_TRACKER_ENDPOINTS)
  for (const tr of t.trackers) {
    const updating = running && tr.updatingUntil > now
    const working = running && !updating && !tr.failure
    const scrape = (n: number) => Math.round(n * tr.share)
    if (!modern) {
      rows.push({
        msg: running && !updating && tr.failure ? tr.failure : '',
        num_downloaded: working ? scrape(t.swarm.downloaded) : -1,
        num_leeches: working ? scrape(t.swarm.leechers) : -1,
        num_peers: working ? Math.min(50, scrape(t.swarm.seeds + t.swarm.leechers)) : 0,
        num_seeds: working ? scrape(t.swarm.seeds) : -1,
        status: !running ? 1 : updating ? 3 : tr.failure ? 4 : 2,
        tier: tr.tier,
        url: tr.url,
      })
      continue
    }
    rows.push(modernTracker(w, t, tr))
  }
  return rows
}

/**
 * A tracker as Web API 2.13+ lists it: status 1/2/4/5/6 with `updating` beside it, the next and earliest announce
 * (Unix seconds; 0 before the first contact) and one entry per local endpoint and BitTorrent version, whose figures
 * the tracker's own take the largest of.
 */
function modernTracker(w: World, t: MockTorrent, tr: MockTracker): JsonObject {
  const s = trackerState(w, t, tr)
  const scrape = (n: number) => Math.round(n * tr.share)
  if (s.status === 1 && !s.updating) {
    // Reset (stopped torrent, paused session): nothing known, no endpoints.
    return { url: tr.url, tier: tr.tier, updating: false, status: 1, msg: '', num_peers: -1, num_seeds: -1, num_leeches: -1, num_downloaded: -1, next_announce: 0, min_announce: 0, endpoints: [] }
  }
  const known = s.status !== 1
  const next = known ? Math.floor(t.nextAnnounce) : 0
  const min = known ? (s.status === 2 ? next - 1500 : next) : 0
  const versions = t.infohashV2 ? [1, 2] : [1]
  const endpoints: JsonObject[] = []
  localEndpoints(w).forEach((name, i) => {
    for (const v of versions) {
      const ok = s.status === 2
      // The IPv6 endpoint hears of fewer peers; the warning comes with the IPv4 answer.
      const peers = ok ? Math.min(50, Math.round(scrape(t.swarm.seeds + t.swarm.leechers) * (i === 0 ? 1 : 0.3))) : -1
      endpoints.push({
        name,
        updating: s.updating,
        status: s.status,
        msg: s.warning && i > 0 ? '' : s.msg,
        bt_version: v,
        num_peers: peers,
        num_seeds: ok ? scrape(t.swarm.seeds) : -1,
        num_leeches: ok ? scrape(t.swarm.leechers) : -1,
        num_downloaded: ok ? scrape(t.swarm.downloaded) : -1,
        next_announce: next,
        min_announce: min,
      })
    }
  })
  const most = (k: string) => endpoints.reduce((n, e) => Math.max(n, Number(e[k])), -1)
  return {
    url: tr.url,
    tier: tr.tier,
    updating: s.updating,
    status: s.status,
    msg: s.msg,
    num_peers: most('num_peers'),
    num_seeds: most('num_seeds'),
    num_leeches: most('num_leeches'),
    num_downloaded: most('num_downloaded'),
    next_announce: next,
    min_announce: min,
    endpoints,
  }
}

export function filesJson(w: World, t: MockTorrent, indexes?: number[]): JsonObject[] {
  if (!t.hasMetadata) return []
  const now = simNow(w)
  const ranges = fileRanges(t)
  const running = isRunning(t)
  const peers = peersNow(w, t, now)
  const avail = running && !isComplete(t) ? (peers.some((p) => p.seed) ? 1 : t.swarm.maxProgress < 1 ? t.swarm.maxProgress : 0) : -1
  const out: JsonObject[] = []
  t.files.forEach((f, index) => {
    if (indexes && !indexes.includes(index)) return
    const item: JsonObject = {
      availability: avail,
      index,
      name: f.path,
      piece_range: ranges[index]!,
      priority: f.priority,
      progress: f.size > 0 ? (f.done >= f.size ? 1 : Math.floor((f.done / f.size) * 1e6) / 1e6) : 1,
      size: f.size,
    }
    if (index === 0) item.is_seed = isComplete(t)
    out.push(item)
  })
  return out
}

/** Pieces being fetched right now: a few per file while data is flowing. */
export function pieceStatesJson(t: MockTorrent): number[] {
  if (!t.hasMetadata) return []
  return pieceStates(t, t.dlspeed > 0 ? Math.max(1, Math.min(8, t.live.size >> 1)) : 0)
}

export function peersSnapshot(w: World, t: MockTorrent): PeersSnapshot {
  const now = simNow(w)
  const showFlags = prefBool(w.prefs, 'resolve_peer_countries')
  const hostNames = atLeast(w.profile, API_PEER_HOST_NAMES)
  const resolveNames = hostNames && prefBool(w.prefs, 'resolve_peer_host_names')
  const i2p = atLeast(w.profile, API_TRACKER_ENDPOINTS)
  const contribution = atLeast(w.profile, API_SEED_MODE)
  const complete = isComplete(t)
  const want = wantedSize(t)
  const ours = want > 0 ? wantedDone(t) / want : 1
  const total = totalSize(t)
  const fetching = t.files.find((f) => f.priority > 0 && f.done < f.size)?.path ?? ''
  const peers = keyed<JsonObject>()
  for (const p of peersNow(w, t, now)) {
    // Before Web API 2.13 an I2P peer has no address, so qBittorrent leaves it out.
    if (p.i2p && !i2p) continue
    const key = peerKey(p)
    const live = t.live.get(key)
    const progress = peerProgress(p, now, t.swarm.maxProgress)
    const { flags, desc } = peerFlags(p, live, complete, fnv1a(key))
    const uploaded = Math.round(live?.uploaded ?? 0)
    const peer: JsonObject = {
      client: p.client,
      connection: p.utp ? 'μTP' : 'BT',
      dl_speed: live?.dlspeed ?? 0,
      downloaded: Math.round(live?.downloaded ?? 0),
      files: (live?.dlspeed ?? 0) > 0 ? fetching : '',
      flags,
      flags_desc: desc,
      peer_id_client: p.peerIdClient,
      progress: round(progress, 4),
      relevance: complete || ours >= 1 ? 0 : round(Math.min(1, Math.max(0, (progress - ours) / (1 - ours))), 4),
      up_speed: live?.upspeed ?? 0,
      uploaded,
    }
    if (contribution) {
      // How much of what the peer has came from us (SyncController::torrentPeersAction).
      const base = total > 0 ? total : uploaded
      const have = progress * base
      peer.contribution = uploaded > 0 && base > 0 ? uploaded / (have > 0 ? have : base) : 0
    }
    if (p.i2p) {
      peer.i2p_dest = p.i2p
    } else {
      peer.ip = p.ip
      peer.port = p.port
      if (hostNames) peer.host_name = resolveNames ? peerHostName(p) : ''
      if (showFlags) {
        peer.country = p.country
        peer.country_code = p.countryCode
      } else if (hostNames) {
        peer.country = null
        peer.country_code = null
      }
    }
    peers[key] = peer
  }
  return { peers, show_flags: showFlags }
}

export function categoryJson(w: World, name: string): JsonObject {
  const c = w.categories.get(name)!
  const out: JsonObject = { name: c.name, savePath: c.savePath }
  // Left out when unset; null since 2.11.10.
  if (c.downloadPath !== undefined) out.download_path = c.downloadPath
  else if (atLeast(w.profile, API_CATEGORY_NULL_PATH)) out.download_path = null
  if (atLeast(w.profile, API_SESSION_PAUSE)) {
    Object.assign(out, {
      ratio_limit: c.ratioLimit,
      seeding_time_limit: c.seedingTimeLimit,
      inactive_seeding_time_limit: c.inactiveSeedingTimeLimit,
      share_limit_action: c.shareLimitAction,
      share_limits_mode: c.shareLimitsMode,
    } satisfies Record<string, Json>)
  }
  return out
}

/** DHT node count: hovers around a few hundred while DHT is on. */
const dhtNodes = (w: World, now: number): number => (prefBool(w.prefs, 'dht') ? 330 + Math.round(80 * wave(now / 6, fnv1a('dht'))) : 0)

export function serverStateJson(w: World): JsonObject {
  const now = simNow(w)
  let dl = 0
  let ul = 0
  let conns = 0
  for (const t of w.torrents.values()) {
    dl += t.dlspeed
    ul += t.upspeed
    conns += t.live.size
  }
  const allDl = Math.round(w.alltimeDlBase + w.sessionDl)
  const allUl = Math.round(w.alltimeUlBase + w.sessionUl)
  const out: JsonObject = {
    alltime_dl: allDl,
    alltime_ul: allUl,
    average_time_queue: 3 + Math.round(18 * wave(now / 4, fnv1a('io'))),
    // Without UPnP nothing forwards the listening port: show "firewalled" (a way to see that state in the UI).
    connection_status: prefBool(w.prefs, 'upnp') ? 'connected' : 'firewalled',
    dht_nodes: dhtNodes(w, now),
    dl_info_data: Math.round(w.sessionDl),
    dl_info_speed: dl,
    dl_rate_limit: w.dlLimit(),
    free_space_on_disk: w.freeSpace(),
    global_ratio: (allUl / Math.max(1, allDl)).toFixed(2),
    last_external_address_v4: '203.0.113.42',
    last_external_address_v6: '2001:db8:2c4e::42',
    queued_io_jobs: 0,
    queueing: w.queueingEnabled(),
    read_cache_hits: '0',
    read_cache_overload: '0',
    refresh_interval: prefNum(w.prefs, 'refresh_interval', 1500),
    total_buffers_size: 1_048_576 + Math.round(6_291_456 * wave(now / 3, fnv1a('buf'))),
    total_peer_connections: conns,
    total_queued_size: 0,
    total_wasted_session: Math.round(w.sessionWasted),
    up_info_data: Math.round(w.sessionUl),
    up_info_speed: ul,
    up_rate_limit: w.upLimit(),
    use_alt_speed_limits: w.altSpeed,
    use_subcategories: prefBool(w.prefs, 'use_subcategories'),
    write_cache_overload: '0',
  }
  if (w.profile.legacy) {
    delete out.last_external_address_v4
    delete out.last_external_address_v6
  }
  // 5.2 dropped the setting: subcategories are always on.
  if (atLeast(w.profile, API_ALWAYS_SUBCATEGORIES)) delete out.use_subcategories
  if (atLeast(w.profile, API_SEED_MODE)) {
    out.queued_tracker_announces = w.sessionPaused ? 0 : Math.round(3 * wave(now / 7, fnv1a('announces')))
    out.request_latency = 12 + Math.round(40 * wave(now / 5, fnv1a('latency')))
  }
  if (atLeast(w.profile, API_SESSION_PAUSE)) out.session_state = w.sessionPaused
  return out
}

/** transfer/info: the speed and connection part of server_state only (queueing, refresh interval etc. are maindata's). */
export function transferInfoJson(w: World): JsonObject {
  const s = serverStateJson(w)
  const pick = (keys: string[]): JsonObject => Object.fromEntries(keys.filter((k) => k in s).map((k) => [k, s[k]!]))
  return pick([
    'connection_status',
    'dht_nodes',
    'dl_info_data',
    'dl_info_speed',
    'dl_rate_limit',
    'last_external_address_v4',
    'last_external_address_v6',
    'up_info_data',
    'up_info_speed',
    'up_rate_limit',
  ])
}

export function mainSnapshot(w: World): MainSnapshot {
  const torrents = keyed<JsonObject>()
  const flags = atLeast(w.profile, API_ANNOUNCE_FLAGS)
  for (const t of w.torrents.values()) torrents[t.hash] = flags ? { ...torrentJson(w, t), ...announceFlags(w, t) } : torrentJson(w, t)
  const categories = keyed<JsonObject>()
  for (const name of w.categories.keys()) categories[name] = categoryJson(w, name)
  let trackers: Record<string, string[]> | null = null
  if (w.profile.trackerMap) {
    trackers = keyed<string[]>()
    for (const t of w.torrents.values()) for (const tr of t.trackers) (trackers[tr.url] ??= []).push(t.hash)
  }
  return {
    torrents,
    categories,
    tags: [...w.tags].sort((a, b) => a.localeCompare(b)),
    trackers,
    server_state: serverStateJson(w),
  }
}
