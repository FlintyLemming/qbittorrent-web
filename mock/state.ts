/**
 * The whole simulated qBittorrent: torrents and their queue, categories, tags, preferences, logs, RSS, search,
 * sessions and the sync snapshots. Handlers read and change it; sim.ts moves it forward to the clock's time.
 */
import { CATEGORIES, STATIC_DIRS, STATIC_FILES, TAGS, TORRENTS } from './data'
import { RidCounter, RidStore, type MainSnapshot, type PeersSnapshot } from './diff'
import { fromFile, fromMagnet, fromSpec, fromUrl, parseLink } from './factory'
import { FakeFs, isAbsolute, normalizePath } from './fs'
import { Logs, startupMessages, type LogLevel } from './log'
import { DEFAULT_SHARE_LIMITS, type MockCategory, type MockTorrent, type ShareLimitAction, type ShareLimits, type ShareLimitsMode } from './model'
import { prefBool, preferencesFor, prefNum, prefStr, type Prefs } from './prefs'
import { RssState } from './rss'
import { validCategoryName } from './select'
import { SearchState } from './search'
import { advance } from './sim'
import { isComplete, joinPath, rootFolder, wantedSize } from './torrent'
import { API_ALWAYS_SUBCATEGORIES, API_SESSION_PAUSE, API_SHARE_ACTION, API_SHARE_MODE, atLeast, profileFor, type ApiProfile } from './version'

export interface MockOptions {
  /** The clock in ms since the epoch (tests drive it); Date.now by default. */
  now?: () => number
  /** Web API version to emulate; QBT_MOCK_API or 2.16.2 (qBittorrent 5.3) by default. */
  api?: string
  /** Pretend Python is missing: search answers 409 (QBT_MOCK_NO_PYTHON=1). */
  noPython?: boolean
}

/** torrents/add options (and those of RSS rules and search downloads). Limits in bytes/s, times in minutes. */
export interface AddOptions {
  savePath?: string
  downloadPath?: string
  useDownloadPath?: boolean
  category?: string
  tags?: string[]
  stopped?: boolean
  /** Take the data as complete without checking it (skip_checking, or seedMode from Web API 2.16). */
  skipChecking?: boolean
  contentLayout?: string
  rename?: string
  upLimit?: number
  dlLimit?: number
  ratioLimit?: number
  seedingTimeLimit?: number
  inactiveSeedingTimeLimit?: number
  shareLimitAction?: ShareLimitAction
  shareLimitsMode?: ShareLimitsMode
  autoTmm?: boolean
  seqDl?: boolean
  firstLastPiecePrio?: boolean
  addToTopOfQueue?: boolean
  stopCondition?: string
  /** Name and size to give a link the mock knows nothing about. */
  name?: string
  size?: number
}

/** What adding one link or file did, and the torrent's hash (the duplicate's for 'duplicate'; '' for 'invalid'). */
export interface AddResult {
  result: 'added' | 'duplicate' | 'invalid'
  hash: string
}

const STOP_CONDITIONS = new Set(['None', 'MetadataReceived', 'FilesChecked'])

const MAX_KNOWN_LINKS = 5000

/** Sessions (or session × torrent for peers) whose sync snapshots are kept. */
const MAX_SYNC_STREAMS = 64

/** The entry for `key`, made when missing, moved to the most-recent end; the least recent go beyond the cap. */
function lru<T>(map: Map<string, T>, key: string, make: () => T): T {
  const v = map.get(key) ?? make()
  map.delete(key)
  map.set(key, v)
  for (const oldest of map.keys()) {
    if (map.size <= MAX_SYNC_STREAMS) break
    map.delete(oldest)
  }
  return v
}

export class World {
  readonly profile: ApiProfile
  readonly clock: () => number
  readonly startedAt: number
  readonly prefs: Prefs
  password = 'adminadmin'

  readonly torrents = new Map<string, MockTorrent>()
  /** Unfinished torrents in queue order (queue position = index + 1). */
  queue: string[] = []
  readonly categories = new Map<string, MockCategory>()
  readonly tags = new Set<string>()
  altSpeed = false
  /** transfer/pauseSession (5.3): every transfer and announce stops; torrents keep their own state. */
  sessionPaused = false
  /** Whether the speed scheduler last put the alternative limits on (null: not evaluated yet). */
  scheduleOn: boolean | null = null

  readonly logs: Logs
  readonly rss: RssState
  readonly search: SearchState

  /** SID → last use (ms). */
  readonly sessions = new Map<string, number>()
  /** Client address → failed logins and ban end (ms). */
  readonly authFailures = new Map<string, { count: number; bannedUntil: number }>()
  /** Until then (ms) the "server" is gone after app/shutdown. */
  downUntil = 0

  readonly rids = new RidCounter()
  /** sync/maindata snapshots per session (qBittorrent keeps a SyncController per session), least recently used first. */
  private readonly mainStores = new Map<string, RidStore<MainSnapshot>>()
  /** sync/torrentPeers snapshots per session and torrent ("sid hash"), least recently used first. */
  private readonly peerStores = new Map<string, RidStore<PeersSnapshot>>()

  /** app/cookies (5.1): what the downloader sends to sites. */
  cookies: { domain: string; expirationDate: number; name: string; path: string; value: string }[] = []

  /** Links whose torrents the mock can name properly (search results), newest last; see rememberLink. */
  readonly knownLinks = new Map<string, { name: string; size: number }>()
  readonly banned = new Set<string>()

  lastTick: number
  sessionDl = 0
  sessionUl = 0
  sessionWasted = 0
  readonly alltimeDlBase = 21_574_182_330_112
  readonly alltimeUlBase = 49_811_402_998_784

  constructor(opts: MockOptions = {}) {
    this.clock = opts.now ?? Date.now
    this.profile = profileFor(opts.api ?? process.env.QBT_MOCK_API)
    this.prefs = preferencesFor(this.profile)
    const nowMs = this.clock()
    this.startedAt = nowMs
    // Begin a few seconds back and simulate up to now, so the first answer already has speeds and queue states.
    this.lastTick = nowMs - 3000
    this.logs = new Logs(nowMs)
    this.rss = new RssState(nowMs)
    this.search = new SearchState(opts.noPython ?? process.env.QBT_MOCK_NO_PYTHON === '1')

    for (const c of CATEGORIES) this.categories.set(c.name, { ...DEFAULT_SHARE_LIMITS, ...c, downloadPath: c.downloadPath })
    for (const tag of TAGS) this.tags.add(tag)

    const now = nowMs / 1000
    TORRENTS.forEach((spec, i) => {
      const t = fromSpec(spec, now, i)
      t.autoTmm = !!spec.category && !spec.savePath
      t.savePath = spec.savePath ?? (spec.category ? this.categoryPath(spec.category) : prefStr(this.prefs, 'save_path', '/downloads'))
      t.downloadPath = t.autoTmm ? this.categoryDownloadPath(spec.category) : ''
      if (spec.state === 'moving') t.autoTmm = false
      this.torrents.set(t.hash, t)
      if (!isComplete(t)) this.queue.push(t.hash)
    })
    this.seedLog(nowMs)
    this.logs.seedPeers(nowMs, 24)
    advance(this, nowMs)
  }

  /** Two hours of history: start-up, torrents restored or added since, their events, background messages. */
  private seedLog(nowMs: number): void {
    const bootAt = nowMs - 2 * 3600_000
    const all = [...this.torrents.values()]
    const entries: [number, LogLevel, string][] = []
    const restored = all.filter((t) => t.addedOn * 1000 < bootAt).map((t) => t.name)
    startupMessages(this.profile.app, restored).forEach(([level, msg], i) => entries.push([bootAt + i * 37, level, msg]))
    for (const t of all) {
      if (t.addedOn * 1000 >= bootAt) entries.push([t.addedOn * 1000, 1, `Added new torrent. Torrent: "${t.name}"`])
      if (t.completionOn * 1000 >= bootAt) entries.push([t.completionOn * 1000, 1, `Torrent download finished. Torrent: "${t.name}"`])
      if (t.error) {
        const file = joinPath(this.contentBase(t), t.files[0]?.path ?? '')
        entries.push([nowMs - 3600_000, 8, `File error alert. Torrent: "${t.name}". File: "${file}". Reason: "${t.name} file_write (${file}) error: ${t.error}"`])
      }
      if (t.missing) entries.push([bootAt + 900, 8, `Failed to restore torrent. Files were probably moved or storage isn't accessible. Torrent: "${t.name}". Reason: "missing files"`])
    }
    for (let at = bootAt + 60_000; at < nowMs - 5_000; at += 90_000 + ((at / 1000) % 60) * 1000) entries.push([at, ...this.logs.ambient()])
    entries.sort((a, b) => a[0] - b[0])
    for (const [at, level, msg] of entries) this.logs.add(level, msg, at)
  }

  now(): number {
    return this.clock()
  }

  // ---- Sync streams ----

  /** The maindata snapshots of a session (a few kept per session; sessions beyond MAX_SYNC_STREAMS are forgotten). */
  mainStore(sid: string): RidStore<MainSnapshot> {
    return lru(this.mainStores, sid, () => new RidStore<MainSnapshot>(this.rids, 8))
  }

  /** The torrentPeers snapshots of one torrent for a session. */
  peerStore(sid: string, hash: string): RidStore<PeersSnapshot> {
    return lru(this.peerStores, `${sid} ${hash}`, () => new RidStore<PeersSnapshot>(this.rids, 4))
  }

  /** Moves the simulation to the clock's time (or `nowMs`, a reading the caller already took). */
  tick(nowMs = this.clock()): void {
    advance(this, nowMs)
  }

  log(level: LogLevel, message: string, atMs = this.clock()): void {
    this.logs.add(level, message, atMs)
  }

  // ---- Paths ----

  defaultSavePath(): string {
    return prefStr(this.prefs, 'save_path', '/downloads')
  }

  /** Where a category's torrents go: its own path (relative ones under the default), else <default>/<name>. */
  categoryPath(name: string): string {
    const base = this.defaultSavePath()
    const own = this.categories.get(name)?.savePath ?? ''
    if (own) return isAbsolute(own) ? normalizePath(own) : joinPath(base, own)
    return name ? joinPath(base, name) : base
  }

  /** A category's incomplete-download folder, '' when none applies. */
  categoryDownloadPath(name: string): string {
    const dp = this.categories.get(name)?.downloadPath
    const temp = prefStr(this.prefs, 'temp_path', '/downloads/incomplete')
    if (dp === false) return ''
    if (typeof dp === 'string' && dp) return isAbsolute(dp) ? normalizePath(dp) : joinPath(temp, dp)
    return prefBool(this.prefs, 'temp_path_enabled') ? joinPath(temp, name) : ''
  }

  /** The folder the data is in now: the download path while unfinished (when one is set), else the save path. */
  contentBase(t: MockTorrent): string {
    return t.downloadPath && !isComplete(t) ? t.downloadPath : t.savePath
  }

  /**
   * qBittorrent's content_path: '' before metadata; the file of a one-file torrent; else the root folder, or the
   * storage folder itself when the files share none ("No subfolder" layout).
   */
  contentPath(t: MockTorrent): string {
    if (!t.hasMetadata || !t.files.length) return ''
    const base = this.contentBase(t)
    if (t.files.length === 1) return joinPath(base, t.files[0]!.path)
    return joinPath(base, rootFolder(t))
  }

  /** qBittorrent's root_path: the common root folder of the files, '' when there is none (or no metadata). */
  rootPath(t: MockTorrent): string {
    const root = t.hasMetadata ? rootFolder(t) : ''
    return root ? joinPath(this.contentBase(t), root) : ''
  }

  /** Applies automatic management: the category decides where the torrent lives (moving it when that changed). */
  relocateAuto(t: MockTorrent): void {
    if (!t.autoTmm) return
    t.downloadPath = this.categoryDownloadPath(t.category)
    this.moveTo(t, this.categoryPath(t.category))
  }

  /** Starts moving a torrent's data (state "moving" for a while), or just sets the path when there is no data yet. */
  moveTo(t: MockTorrent, dest: string): void {
    const to = normalizePath(dest)
    if (to === t.savePath && t.op?.kind !== 'moving') return
    const now = this.clock() / 1000
    const bytes = t.files.reduce((n, f) => n + Math.min(f.size, f.done), 0)
    if (!t.hasMetadata || bytes === 0 || t.op?.kind === 'checking') {
      t.savePath = to
      return
    }
    // Moving between "devices" (to the NAS or a USB disk) is slow, within the same one quick.
    const slow = /^\/mnt\//.test(to) !== /^\/mnt\//.test(t.savePath)
    const secs = Math.min(600, Math.max(2, bytes / ((slow ? 25 : 180) * 1024 * 1024)))
    t.op = { kind: 'moving', start: now, until: now + secs, to }
    this.log(2, `Moving torrent: "${t.name}". Source: "${t.savePath}". Destination: "${to}"`)
  }

  /** Starts a hash check. `wipe`: the data turns out to be gone (missing files). */
  check(t: MockTorrent, opts: { thenStop?: boolean } = {}): void {
    if (!t.hasMetadata) return
    const now = this.clock() / 1000
    const wipe = t.missing
    const bytes = wipe ? wantedSize(t) * 0.02 : t.files.reduce((n, f) => n + Math.min(f.size, f.done), 0)
    const secs = Math.min(300, Math.max(1.2, bytes / (400 * 1024 * 1024)))
    t.op = { kind: 'checking', start: now, until: now + secs, thenStop: opts.thenStop ?? t.mode === 'stopped', wipe }
    t.error = null
    t.missing = false
  }

  // ---- Categories and tags ----

  /** Whether "a/b" is a subcategory of "a": a setting before 5.2 (Web API 2.15), always since. */
  subcategories(): boolean {
    return atLeast(this.profile, API_ALWAYS_SUBCATEGORIES) || prefBool(this.prefs, 'use_subcategories')
  }

  /** Creates a category (and, with subcategories, its parents). */
  ensureCategory(name: string, savePath = '', downloadPath?: string | false, limits: Partial<ShareLimits> = {}): void {
    if (!name) return
    if (this.subcategories()) {
      const parts = name.split('/')
      for (let i = 1; i < parts.length; i++) {
        const parent = parts.slice(0, i).join('/')
        if (!this.categories.has(parent)) this.categories.set(parent, { ...DEFAULT_SHARE_LIMITS, name: parent, savePath: '', downloadPath: undefined })
      }
    }
    if (!this.categories.has(name)) this.categories.set(name, { ...DEFAULT_SHARE_LIMITS, ...limits, name, savePath, downloadPath })
  }

  // ---- Share limits ----

  /** The global share limits (preferences): -1 = none; action and mode never "Default". */
  globalShareLimits(): ShareLimits {
    const limit = (enabled: string, key: string) => (prefBool(this.prefs, enabled) ? Math.max(-1, prefNum(this.prefs, key, -1)) : -1)
    const acts: ShareLimitAction[] = ['Stop', 'Remove', 'EnableSuperSeeding', 'RemoveWithContent']
    const mode = prefStr(this.prefs, 'share_limits_mode', 'MatchAny')
    return {
      ratioLimit: limit('max_ratio_enabled', 'max_ratio'),
      seedingTimeLimit: limit('max_seeding_time_enabled', 'max_seeding_time'),
      inactiveSeedingTimeLimit: limit('max_inactive_seeding_time_enabled', 'max_inactive_seeding_time'),
      shareLimitAction: acts[prefNum(this.prefs, 'max_ratio_act', 0)] ?? 'Stop',
      shareLimitsMode: mode === 'MatchAll' ? 'MatchAll' : 'MatchAny',
    }
  }

  /** A category's limits with its "Default"s filled from its parent category, then the global ones (5.3). */
  categoryShareLimits(name: string): ShareLimits {
    if (!name || !atLeast(this.profile, API_SESSION_PAUSE)) return this.globalShareLimits()
    const own = this.categories.get(name) ?? DEFAULT_SHARE_LIMITS
    const i = name.lastIndexOf('/')
    return fillDefaults(own, () => this.categoryShareLimits(i > 0 ? name.slice(0, i) : ''))
  }

  /** The limits in force for a torrent: its own, else its category's, else the global ones (TorrentImpl::effectiveShareLimits). */
  effectiveShareLimits(t: MockTorrent): ShareLimits {
    const own: ShareLimits = {
      ratioLimit: t.ratioLimit,
      seedingTimeLimit: t.seedingTimeLimit,
      inactiveSeedingTimeLimit: t.inactiveSeedingTimeLimit,
      // Versions without per-torrent actions or modes act as if they were "Default".
      shareLimitAction: atLeast(this.profile, API_SHARE_ACTION) ? t.shareLimitAction : 'Default',
      shareLimitsMode: atLeast(this.profile, API_SHARE_MODE) ? t.shareLimitsMode : 'Default',
    }
    return fillDefaults(own, () => this.categoryShareLimits(t.category))
  }

  ensureTags(tags: readonly string[]): void {
    for (const t of tags) if (t) this.tags.add(t)
  }

  // ---- Adding and removing ----

  /** Places a new torrent with torrents/add options. False when it is already there (duplicate). */
  add(t: MockTorrent, o: AddOptions): boolean {
    const nowMs = this.clock()
    const now = nowMs / 1000
    const existing = this.torrents.get(t.hash)
    if (existing) {
      if (prefBool(this.prefs, 'merge_trackers')) {
        for (const tr of t.trackers) if (!existing.trackers.some((x) => x.url === tr.url)) existing.trackers.push({ ...tr, tier: existing.trackers.length })
        this.log(2, `Merging trackers into existing torrent. Torrent: "${existing.name}"`)
      } else {
        this.log(4, `Detected an attempt to add a duplicate torrent. Existing torrent: "${existing.name}". Torrent infohash: ${t.hash}. Result: Merging of trackers is disabled`)
      }
      return false
    }
    if (o.rename?.trim()) t.name = o.rename.trim()
    applyLayout(t, o.contentLayout ?? prefStr(this.prefs, 'torrent_content_layout', 'Original'))
    // A category that does not exist is created; one that cannot be (an invalid name) is dropped, as in qBittorrent.
    const category = o.category && validCategoryName(o.category) ? o.category : ''
    if (category) this.ensureCategory(category)
    t.category = category
    const tags = o.tags ?? []
    this.ensureTags(tags)
    t.tags = new Set(tags)
    // An explicit save path means manual management unless autoTMM says otherwise.
    t.autoTmm = o.autoTmm ?? (o.savePath?.trim() ? false : prefBool(this.prefs, 'auto_tmm_enabled'))
    if (t.autoTmm) {
      t.savePath = this.categoryPath(t.category)
      t.downloadPath = this.categoryDownloadPath(t.category)
    } else {
      const manualDefault = prefBool(this.prefs, 'use_category_paths_in_manual_mode') && t.category ? this.categoryPath(t.category) : this.defaultSavePath()
      // A relative save path is relative to the default one.
      const own = o.savePath?.trim()
      t.savePath = own ? (isAbsolute(own) ? normalizePath(own) : joinPath(this.defaultSavePath(), own)) : manualDefault
      const useDl = o.useDownloadPath ?? prefBool(this.prefs, 'temp_path_enabled')
      t.downloadPath = useDl ? normalizePath(o.downloadPath?.trim() || prefStr(this.prefs, 'temp_path', '/downloads/incomplete')) : ''
    }
    const stoppedPref = this.profile.legacy ? 'start_paused_enabled' : 'add_stopped_enabled'
    t.mode = (o.stopped ?? prefBool(this.prefs, stoppedPref)) ? 'stopped' : 'auto'
    const cond = o.stopCondition ?? prefStr(this.prefs, 'torrent_stop_condition', 'None')
    t.stopCondition = STOP_CONDITIONS.has(cond) ? (cond as MockTorrent['stopCondition']) : 'None'
    t.upLimit = Math.max(0, o.upLimit ?? 0)
    t.dlLimit = Math.max(0, o.dlLimit ?? 0)
    t.ratioLimit = o.ratioLimit ?? -2
    t.seedingTimeLimit = o.seedingTimeLimit ?? -2
    t.inactiveSeedingTimeLimit = o.inactiveSeedingTimeLimit ?? -2
    t.shareLimitAction = o.shareLimitAction ?? 'Default'
    t.shareLimitsMode = o.shareLimitsMode ?? 'Default'
    t.seqDl = o.seqDl ?? false
    t.firstLastPiecePrio = o.firstLastPiecePrio ?? false
    t.addedOn = Math.floor(now)
    t.lastActivity = Math.floor(now)
    t.nextAnnounce = now + 1800

    if (o.skipChecking && t.hasMetadata) {
      // "Skip hash check": the data is taken to be there already.
      for (const f of t.files) f.done = f.priority > 0 ? f.size : 0
      t.completionOn = Math.floor(now)
      t.seenComplete = Math.floor(now)
      t.seedRank = now
    } else if (t.hasMetadata && t.mode !== 'stopped') {
      this.check(t, { thenStop: t.stopCondition === 'FilesChecked' })
    }
    if (!isComplete(t)) {
      if (o.addToTopOfQueue ?? prefBool(this.prefs, 'add_to_top_of_queue')) this.queue.unshift(t.hash)
      else this.queue.push(t.hash)
    }
    for (const tr of t.trackers) tr.updatingUntil = now + 1 + (tr.tier % 3)
    this.torrents.set(t.hash, t)
    this.log(1, `Added new torrent. Torrent: "${t.name}"`, nowMs)
    return true
  }

  /** Notes what a link downloads (a search result), keeping the latest few thousand so hours of searching stay small. */
  rememberLink(url: string, what: { name: string; size: number }): void {
    this.knownLinks.delete(url)
    this.knownLinks.set(url, what)
    for (const oldest of this.knownLinks.keys()) {
      if (this.knownLinks.size <= MAX_KNOWN_LINKS) break
      this.knownLinks.delete(oldest)
    }
  }

  /** Adds a magnet, bare info-hash or URL. */
  addFromLink(link: string, nowMs: number, o: AddOptions): AddResult {
    const parsed = parseLink(link)
    if (!parsed) return { result: 'invalid', hash: '' }
    const known = this.knownLinks.get(link.trim()) ?? this.rssLink(link.trim()) ?? (o.name ? { name: o.name, size: o.size ?? 0 } : undefined)
    const now = nowMs / 1000
    let t: MockTorrent
    if (parsed.kind === 'magnet') {
      t = fromMagnet({ ...parsed, name: parsed.name || known?.name || '' }, now, known?.size || undefined)
    } else {
      t = fromUrl(parsed.url, now, known && known.size > 0 ? known : known ? { name: known.name, size: 0 } : undefined)
    }
    return { result: this.add(t, o) ? 'added' : 'duplicate', hash: t.hash }
  }

  /** An RSS article's torrent link: its title and size name the torrent. */
  private rssLink(link: string): { name: string; size: number } | undefined {
    for (const { feed } of this.rss.feeds()) {
      const a = feed.articles.find((x) => x.torrentURL === link)
      if (a) return { name: a.title, size: a.size }
    }
    return undefined
  }

  /** Adds an uploaded .torrent file; throws when it is not one. */
  addFromFile(bytes: Uint8Array, filename: string, nowMs: number, o: AddOptions): AddResult {
    const t = fromFile(bytes, filename, nowMs / 1000)
    return { result: this.add(t, o) ? 'added' : 'duplicate', hash: t.hash }
  }

  remove(hash: string, deleteFiles: boolean): void {
    const t = this.torrents.get(hash)
    if (!t) return
    this.torrents.delete(hash)
    this.queue = this.queue.filter((h) => h !== hash)
    for (const key of [...this.peerStores.keys()]) if (key.endsWith(' ' + hash)) this.peerStores.delete(key)
    this.log(1, deleteFiles ? `Removed torrent and deleted its content. Torrent: "${t.name}"` : `Removed torrent. Torrent: "${t.name}"`)
  }

  // ---- Limits ----

  /** The global limits in force (alternative ones while the turtle is on), bytes/s, 0 = unlimited. */
  dlLimit(): number {
    return prefNum(this.prefs, this.altSpeed ? 'alt_dl_limit' : 'dl_limit', 0)
  }

  upLimit(): number {
    return prefNum(this.prefs, this.altSpeed ? 'alt_up_limit' : 'up_limit', 0)
  }

  /** Peer sources switched off in the preferences. */
  peerSourcesOff(): Set<string> {
    return new Set((['dht', 'pex', 'lsd'] as const).filter((k) => !prefBool(this.prefs, k)))
  }

  queueingEnabled(): boolean {
    return prefBool(this.prefs, 'queueing_enabled')
  }

  /** 1-based queue position of an unfinished torrent; 0 when not queued (finished, or queueing off). */
  queuePosition(hash: string): number {
    if (!this.queueingEnabled()) return 0
    const i = this.queue.indexOf(hash)
    return i < 0 ? 0 : i + 1
  }

  // ---- The fake disk ----

  disk(): FakeFs {
    const fs = new FakeFs()
    for (const d of STATIC_DIRS) fs.addDir(d)
    for (const f of STATIC_FILES) fs.addFile(f)
    fs.addDir(this.defaultSavePath())
    fs.addDir(prefStr(this.prefs, 'temp_path', '/downloads/incomplete'))
    for (const c of this.categories.keys()) fs.addDir(this.categoryPath(c))
    for (const t of this.torrents.values()) {
      fs.addDir(t.savePath)
      if (!t.hasMetadata) continue
      const base = this.contentBase(t)
      for (const f of t.files) if (f.done > 0 && !t.missing) fs.addFile(joinPath(base, f.path))
    }
    return fs
  }

  /** Free space on the pretend disk: shrinks as data comes in. */
  freeSpace(): number {
    return Math.max(0, 1_973_412_311_040 - Math.round(this.sessionDl))
  }
}

/** `own` with every "Default" (-2 or "Default") taken from `parent()` (asked only when needed). */
function fillDefaults(own: ShareLimits, parent: () => ShareLimits): ShareLimits {
  const open =
    own.ratioLimit === -2 || own.seedingTimeLimit === -2 || own.inactiveSeedingTimeLimit === -2 || own.shareLimitAction === 'Default' || own.shareLimitsMode === 'Default'
  if (!open) return { ...own }
  const p = parent()
  return {
    ratioLimit: own.ratioLimit === -2 ? p.ratioLimit : own.ratioLimit,
    seedingTimeLimit: own.seedingTimeLimit === -2 ? p.seedingTimeLimit : own.seedingTimeLimit,
    inactiveSeedingTimeLimit: own.inactiveSeedingTimeLimit === -2 ? p.inactiveSeedingTimeLimit : own.inactiveSeedingTimeLimit,
    shareLimitAction: own.shareLimitAction === 'Default' ? p.shareLimitAction : own.shareLimitAction,
    shareLimitsMode: own.shareLimitsMode === 'Default' ? p.shareLimitsMode : own.shareLimitsMode,
  }
}

/** "Subfolder" wraps a single file in a folder; "NoSubfolder" drops the root folder. */
export function applyLayout(t: MockTorrent, layout: string): void {
  const apply = (files: MockTorrent['files']) => {
    if (!files.length) return
    const probe = { ...t, files }
    const root = rootFolder(probe)
    if (layout === 'Subfolder' && !root) {
      const folder = files[0]!.path.replace(/\.[^.]+$/, '') || t.name
      for (const f of files) f.path = `${folder}/${f.path}`
    } else if (layout === 'NoSubfolder' && root) {
      for (const f of files) f.path = f.path.slice(root.length + 1)
    }
  }
  apply(t.files)
  if (t.pendingFiles) apply(t.pendingFiles)
}
