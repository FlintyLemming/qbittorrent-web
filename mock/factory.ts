/**
 * Making MockTorrents: from the start-up catalog, from magnet links and URLs (contents guessed from the name), and from
 * uploaded .torrent files (decoded for real, so names, files, trackers and the info-hash are the file's own).
 */
import { bint, blist, bstr, decodeTorrent, isDict, type BDict, type BValue } from './bencode'
import { trackerHealth, type TorrentSpec } from './data'
import type { FilePriority, MockFile, MockTorrent, MockTracker } from './model'
import { fnv1a, mulberry32, randInt, sha1hex, sha256hex } from './random'
import { autoPieceLength, generatedInfo, guessFiles, infoHashOf, setProgress, wantedDone, wantedSize } from './torrent'

const DAY = 86_400

/** A tracker entry for `url`, not contacted yet. */
export function makeTracker(url: string, tier: number, share: number, updatingUntil = 0): MockTracker {
  return { url, tier, ...trackerHealth(url), updatingUntil, contacted: false, share }
}

export function makeTrackers(tiers: readonly (readonly string[])[], seed: number): MockTracker[] {
  const rnd = mulberry32(seed ^ 0x7a)
  const out: MockTracker[] = []
  tiers.forEach((urls, tier) => {
    for (const url of urls) out.push(makeTracker(url, tier, 0.55 + rnd() * 0.45))
  })
  return out
}

/** A torrent with every field at its "just created" value. */
export function blankTorrent(hash: string, name: string, now: number): MockTorrent {
  const seed = fnv1a(hash)
  return {
    hash,
    infohashV1: hash,
    infohashV2: '',
    name,
    hasMetadata: true,
    files: [],
    pendingFiles: null,
    metaAt: Infinity,
    pieceLength: 1024 * 1024,
    info: null,
    private: false,
    comment: '',
    createdBy: '',
    creationDate: -1,
    trackers: [],
    webSeeds: [],
    announceList: [],
    category: '',
    tags: new Set(),
    savePath: '',
    downloadPath: '',
    autoTmm: false,
    addedOn: now,
    completionOn: -1,
    seenComplete: -1,
    lastActivity: now,
    timeActive: 0,
    seedingTime: 0,
    inactiveFor: 0,
    mode: 'auto',
    queued: false,
    error: null,
    missing: false,
    op: null,
    stopCondition: 'None',
    seqDl: false,
    firstLastPiecePrio: false,
    superSeeding: false,
    dlLimit: 0,
    upLimit: 0,
    ratioLimit: -2,
    seedingTimeLimit: -2,
    inactiveSeedingTimeLimit: -2,
    shareLimitAction: 'Default',
    shareLimitsMode: 'Default',
    downloaded: 0,
    uploaded: 0,
    downloadedSession: 0,
    uploadedSession: 0,
    wasted: 0,
    dlspeed: 0,
    upspeed: 0,
    baseDl: 0,
    baseUl: 0,
    swarm: { seeds: 0, leechers: 0, downloaded: 0, maxProgress: 1, pool: 0 },
    seed,
    seedRank: 0,
    nextAnnounce: now + 60 + (seed % 1500),
    pool: null,
    extraPeers: [],
    live: new Map(),
  }
}

const specFiles = (spec: TorrentSpec): MockFile[] =>
  typeof spec.files === 'number'
    ? [{ path: spec.name, size: spec.files, priority: 1, done: 0 }]
    : spec.files.map(([path, size, priority]) => ({ path, size, priority: priority ?? 1, done: 0 }))

const COMPLETE: ReadonlySet<string> = new Set(['uploading', 'stalledUP', 'queuedUP', 'forcedUP', 'stoppedUP', 'moving', 'missingFiles'])

/** A catalog entry as it stands when the mock starts (`now` in seconds); paths are set by the world. */
export function fromSpec(spec: TorrentSpec, now: number, index: number): MockTorrent {
  const files = specFiles(spec)
  const probe = blankTorrent('', spec.name, now)
  probe.files = files
  probe.pieceLength = spec.pieceKiB * 1024
  probe.private = spec.private ?? false
  generatedInfo(probe)
  const hash = infoHashOf(probe)
  const t = blankTorrent(hash, spec.name, now)
  Object.assign(t, { files, pieceLength: probe.pieceLength, info: probe.info, private: probe.private })
  if (spec.hybrid) t.infohashV2 = sha256hex(hash + spec.name)
  t.comment = spec.comment ?? ''
  t.createdBy = spec.createdBy ?? 'qBittorrent v4.6.7'
  t.creationDate = Math.floor(now - spec.createdDaysAgo * DAY)
  t.announceList = spec.trackers.map((tier) => [...tier])
  t.trackers = makeTrackers(spec.trackers, t.seed)
  t.webSeeds = [...(spec.webSeeds ?? [])]
  t.category = spec.category
  t.tags = new Set(spec.tags)
  t.seqDl = spec.seqDl ?? false
  t.firstLastPiecePrio = spec.firstLastPiecePrio ?? false
  t.dlLimit = (spec.dlLimitKiB ?? 0) * 1024
  t.upLimit = (spec.upLimitKiB ?? 0) * 1024
  t.ratioLimit = spec.ratioLimit ?? -2
  t.shareLimitAction = spec.shareLimitAction ?? 'Default'
  t.shareLimitsMode = spec.shareLimitsMode ?? 'Default'
  t.baseDl = spec.speed[0] * 1024
  t.baseUl = spec.speed[1] * 1024
  t.swarm = { seeds: spec.swarm[0], leechers: spec.swarm[1], downloaded: spec.swarm[2], maxProgress: spec.maxProgress ?? 1, pool: spec.pool }

  const complete = COMPLETE.has(spec.state)
  setProgress(t, complete ? 1 : (spec.progress ?? 0))
  t.addedOn = Math.floor(now - spec.addedDaysAgo * DAY)
  const age = now - t.addedOn
  if (complete) {
    t.completionOn = Math.floor(now - (spec.completedDaysAgo ?? spec.addedDaysAgo) * DAY)
    t.seedingTime = Math.floor((now - t.completionOn) * 0.62)
  }
  t.mode = spec.state === 'stoppedDL' || spec.state === 'stoppedUP' ? 'stopped' : spec.state === 'forcedDL' || spec.state === 'forcedUP' ? 'forced' : 'auto'
  t.timeActive = Math.floor(age * (t.mode === 'stopped' ? 0.3 : 0.75))
  t.downloaded = Math.round(wantedDone(t) * 1.012)
  t.uploaded = Math.round(complete ? (spec.ratio ?? 0) * Math.max(t.downloaded, wantedSize(t)) : t.downloaded * 0.12)
  t.wasted = Math.round(t.downloaded * 0.002)
  // Seeds rank for the upload slots: recently finished first; the queued ones last.
  t.seedRank = spec.state === 'queuedUP' ? -1000 - index : 1000 - (spec.completedDaysAgo ?? 0)
  t.lastActivity = Math.floor(t.mode === 'stopped' ? now - Math.min(age, 6 * 3600) : now - 4)
  t.seenComplete = complete ? Math.floor(now - (t.mode === 'stopped' ? 3600 : 30)) : spec.swarm[0] > 0 ? Math.floor(now - 90) : Math.floor(now - 41 * DAY)

  switch (spec.state) {
    case 'metaDL':
      // A magnet whose swarm never answers: its files exist only on paper.
      t.pendingFiles = t.files
      t.files = []
      t.hasMetadata = false
      t.downloaded = 0
      t.uploaded = 0
      t.seenComplete = -1
      t.creationDate = -1
      t.createdBy = ''
      break
    case 'checkingDL': {
      const secs = Math.min(300, Math.max(60, wantedDone(t) / (350 * 1024 * 1024)))
      t.op = { kind: 'checking', start: now - 40, until: now + secs, thenStop: false, wipe: false }
      break
    }
    case 'moving': {
      const secs = Math.min(600, Math.max(30, wantedSize(t) / (25 * 1024 * 1024)))
      t.op = { kind: 'moving', start: now - 8, until: now + secs, to: spec.moveTo ?? '/downloads' }
      break
    }
    case 'error':
      t.error = spec.error ?? 'Input/output error'
      break
    case 'missingFiles':
      t.missing = true
      break
  }
  return t
}

/** A new swarm for a torrent the catalog does not know (sizes and speeds from its hash). */
function freshSwarm(t: MockTorrent): void {
  const rnd = mulberry32(t.seed)
  const seeds = randInt(rnd, 8, 900)
  t.swarm = { seeds, leechers: randInt(rnd, 1, Math.max(2, Math.floor(seeds / 4))), downloaded: randInt(rnd, seeds, seeds * 40), maxProgress: 1, pool: randInt(rnd, 8, 40) }
  t.baseDl = randInt(rnd, 1024, 9216) * 1024
  t.baseUl = randInt(rnd, 40, 400) * 1024
}

const BASE32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'

/** A base32 info-hash (32 chars) as hex. */
function base32ToHex(s: string): string | null {
  let bits = ''
  for (const ch of s.toUpperCase()) {
    const v = BASE32.indexOf(ch)
    if (v < 0) return null
    bits += v.toString(2).padStart(5, '0')
  }
  let hex = ''
  for (let i = 0; i + 4 <= bits.length; i += 4) hex += parseInt(bits.slice(i, i + 4), 2).toString(16)
  return hex.length === 40 ? hex : null
}

const normalizeHash = (s: string): string | null =>
  /^[0-9a-f]{40}$/i.test(s) ? s.toLowerCase() : /^[a-z2-7]{32}$/i.test(s) ? base32ToHex(s) : null

export type ParsedLink =
  | { kind: 'magnet'; hash: string; v2: string; name: string; trackers: string[]; webSeeds: string[] }
  | { kind: 'url'; url: string }

/** A line of torrents/add `urls`: a magnet link, a bare info-hash, or an http(s)/ftp URL; null when none of these. */
export function parseLink(raw: string): ParsedLink | null {
  const s = raw.trim()
  if (!s) return null
  const bare = normalizeHash(s)
  if (bare) return { kind: 'magnet', hash: bare, v2: '', name: '', trackers: [], webSeeds: [] }
  if (/^magnet:\?/i.test(s)) {
    const q = new URLSearchParams(s.slice(s.indexOf('?') + 1))
    let hash = ''
    let v2 = ''
    for (const xt of q.getAll('xt')) {
      const m1 = /^urn:btih:([0-9a-z]+)$/i.exec(xt)
      if (m1) hash = normalizeHash(m1[1]!) ?? hash
      const m2 = /^urn:btmh:1220([0-9a-f]{64})$/i.exec(xt)
      if (m2) v2 = m2[1]!.toLowerCase()
    }
    if (!hash && v2) hash = v2.slice(0, 40)
    if (!hash) return null
    return { kind: 'magnet', hash, v2, name: q.get('dn') ?? '', trackers: q.getAll('tr'), webSeeds: q.getAll('ws') }
  }
  if (/^(https?|ftp):\/\/\S+$/i.test(s)) return { kind: 'url', url: s }
  return null
}

/** What a URL most likely downloads: a known result's name, the `f=` of tracker download links, or the file name. */
export function nameFromUrl(url: string): string {
  try {
    const u = new URL(url)
    const f = u.searchParams.get('f')
    const last = f ?? decodeURIComponent(u.pathname.split('/').filter(Boolean).at(-1) ?? '')
    const name = last.replace(/\.torrent$/i, '').replace(/_archive$/, '')
    return name || u.hostname
  } catch {
    return url
  }
}

/** A torrent from a magnet: no metadata until the swarm sends it (a few seconds after it starts). */
export function fromMagnet(link: Extract<ParsedLink, { kind: 'magnet' }>, now: number, size?: number): MockTorrent {
  const name = link.name || link.hash
  const t = blankTorrent(link.hash, name, now)
  t.infohashV2 = link.v2
  if (link.v2 && link.hash === link.v2.slice(0, 40)) t.infohashV1 = ''
  freshSwarm(t)
  const files = guessFiles(link.name || `torrent-${link.hash.slice(0, 8)}`, size)
  t.pieceLength = autoPieceLength(files.reduce((n, f) => n + f.size, 0))
  t.pendingFiles = files
  t.hasMetadata = false
  t.metaAt = now + 3 + (t.seed % 5)
  t.announceList = link.trackers.map((u) => [u])
  t.trackers = makeTrackers(t.announceList, t.seed)
  t.webSeeds = link.webSeeds
  t.seenComplete = -1
  return t
}

/** Turns a magnet's pending files into real ones (metadata received). */
export function receiveMetadata(t: MockTorrent): void {
  if (t.hasMetadata || !t.pendingFiles) return
  t.files = t.pendingFiles
  t.pendingFiles = null
  t.hasMetadata = true
  t.createdBy = 'mktorrent 1.1'
  t.creationDate = Math.floor(t.addedOn - 86_400 * (1 + (t.seed % 300)))
  generatedInfo(t)
}

/** A torrent fetched from a URL: contents guessed from its name (or what a search/RSS result said). */
export function fromUrl(url: string, now: number, known?: { name: string; size: number }): MockTorrent {
  const name = known?.name ?? nameFromUrl(url)
  const files = guessFiles(name, known?.size)
  const probe = blankTorrent('', name, now)
  probe.files = files
  probe.pieceLength = autoPieceLength(files.reduce((n, f) => n + f.size, 0))
  generatedInfo(probe)
  const t = blankTorrent(infoHashOf(probe), files.length === 1 ? files[0]!.path : name, now)
  Object.assign(t, { files, pieceLength: probe.pieceLength, info: probe.info })
  freshSwarm(t)
  const host = (() => {
    try {
      return new URL(url).hostname
    } catch {
      return ''
    }
  })()
  t.announceList = [['udp://tracker.opentrackr.org:1337/announce'], ...(host ? [[`https://${host}/announce`]] : [])]
  t.trackers = makeTrackers(t.announceList, t.seed)
  t.createdBy = 'mktorrent 1.1'
  t.creationDate = Math.floor(now - 86_400 * (1 + (t.seed % 200)))
  return t
}

const utf8 = (v: BValue | undefined): string => bstr(v)

/**
 * A torrent from an uploaded .torrent file. Throws (BencodeError, or Error) when the file is not a valid torrent.
 * `fallbackName` (the upload's file name) is used when the info dictionary has no name.
 */
export function fromFile(bytes: Uint8Array, fallbackName: string, now: number): MockTorrent {
  const { root, info, infoBytes } = decodeTorrent(bytes)
  const pieceLength = bint(info['piece length'])
  if (!pieceLength || pieceLength <= 0) throw new Error('missing piece length')
  const v2 = bint(info['meta version']) === 2
  const hasV1 = info.pieces instanceof Uint8Array
  const v2hash = v2 ? sha256hex(infoBytes) : ''
  const v1hash = hasV1 ? sha1hex(infoBytes) : ''
  const hash = v1hash || v2hash.slice(0, 40)
  if (!hash) throw new Error('no info-hash')
  const name = utf8(info['name.utf-8']) || utf8(info.name) || fallbackName.replace(/\.torrent$/i, '') || hash

  const files: MockFile[] = []
  const prio: FilePriority = 1
  if (Array.isArray(info.files)) {
    for (const f of info.files) {
      if (!isDict(f)) continue
      const parts = blist(f['path.utf-8']).length ? blist(f['path.utf-8']) : blist(f.path)
      // BEP 47 padding files are not shown by qBittorrent.
      if (/p/.test(utf8(f.attr))) continue
      files.push({ path: [name, ...parts.map(utf8)].join('/'), size: bint(f.length) ?? 0, priority: prio, done: 0 })
    }
  } else if (isDict(info['file tree'])) {
    walkFileTree(info['file tree'], [name], files)
  } else {
    files.push({ path: name, size: bint(info.length) ?? 0, priority: prio, done: 0 })
  }
  if (!files.length) throw new Error('no files')

  const t = blankTorrent(hash, name, now)
  t.infohashV1 = v1hash
  t.infohashV2 = v2hash
  t.files = files
  t.pieceLength = pieceLength
  t.info = { kind: 'raw', bytes: infoBytes }
  t.private = bint(info.private) === 1
  t.comment = utf8(root['comment.utf-8']) || utf8(root.comment)
  t.createdBy = utf8(root['created by'])
  t.creationDate = bint(root['creation date']) ?? -1
  const tiers = blist(root['announce-list'])
    .map((tier) => blist(tier).map(utf8).filter(Boolean))
    .filter((tier) => tier.length)
  t.announceList = tiers.length ? tiers : utf8(root.announce) ? [[utf8(root.announce)]] : []
  t.trackers = makeTrackers(t.announceList, t.seed)
  const ws = root['url-list']
  t.webSeeds = Array.isArray(ws) ? ws.map(utf8).filter(Boolean) : utf8(ws) ? [utf8(ws)] : []
  freshSwarm(t)
  return t
}

/** BEP 52 (v2) file tree: nested dictionaries whose leaves are { "": { length } }. */
function walkFileTree(node: BDict, prefix: string[], out: MockFile[]): void {
  for (const [key, child] of Object.entries(node)) {
    if (!isDict(child)) continue
    const leaf = child['']
    if (isDict(leaf)) out.push({ path: [...prefix, key].join('/'), size: bint(leaf.length) ?? 0, priority: 1, done: 0 })
    else walkFileTree(child, [...prefix, key], out)
  }
}
