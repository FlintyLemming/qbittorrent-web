/**
 * The mock's internal picture of a torrent. API answers are derived from it (views.ts); the simulation (sim.ts) moves
 * it forward in time. Times are Unix seconds (floats), sizes bytes, speeds bytes/s.
 */

/** 0 do not download, 1 normal, 6 high, 7 maximal. */
export type FilePriority = 0 | 1 | 6 | 7

export interface MockFile {
  /** Path inside the torrent, root folder included for multi-file torrents ("Sintel/Sintel.mp4"). */
  path: string
  size: number
  priority: FilePriority
  /** Bytes of this file on disk and verified. */
  done: number
}

/**
 * How a failing tracker fails (the Web API 2.13+ status): 4 not working (timeout, unknown host, unsupported scheme),
 * 5 the tracker answered with an error ("tracker error"), 6 every endpoint skipped it ("unreachable").
 */
export type TrackerFailState = 4 | 5 | 6

export interface MockTracker {
  url: string
  tier: number
  /** Why announces fail for good (dead host, unsupported scheme, the tracker's failure reason), or null when it works. */
  failure: string | null
  failState: TrackerFailState
  /** The message a working tracker sends along (its "warning message"), or null. */
  warning: string | null
  /** The tracker shows "updating" until this time (after a (re)announce). */
  updatingUntil: number
  /** Has answered (or failed) since the torrent started: before that it is "not contacted" (qBittorrent resets on stop). */
  contacted: boolean
  /** Scales the swarm figures this tracker reports, so trackers of one torrent disagree a little. */
  share: number
}

/** What happens when a share limit is reached; "Default" defers to the category, then the global setting. */
export type ShareLimitAction = 'Default' | 'Stop' | 'Remove' | 'RemoveWithContent' | 'EnableSuperSeeding'
/** Whether any or all of the set share limits must be reached; "Default" defers like the action. */
export type ShareLimitsMode = 'Default' | 'MatchAny' | 'MatchAll'

/** Share limits as a torrent or category keeps them: -2 = defer (category, then global), -1 = none. */
export interface ShareLimits {
  ratioLimit: number
  seedingTimeLimit: number
  inactiveSeedingTimeLimit: number
  shareLimitAction: ShareLimitAction
  shareLimitsMode: ShareLimitsMode
}

export const DEFAULT_SHARE_LIMITS: Readonly<ShareLimits> = {
  ratioLimit: -2,
  seedingTimeLimit: -2,
  inactiveSeedingTimeLimit: -2,
  shareLimitAction: 'Default',
  shareLimitsMode: 'Default',
}

/** Stopped; started (queued by the queueing system when over the limits); force-started (ignores the queue). */
export type RunMode = 'stopped' | 'auto' | 'forced'

export type Op =
  /** Hash check: `progress` shows how far it got; `wipe` when the data turns out to be gone (missing files). */
  | { kind: 'checking'; start: number; until: number; thenStop: boolean; wipe: boolean }
  | { kind: 'moving'; start: number; until: number; to: string }

/** What the swarm looks like from the trackers (scrape) and how far its best peer has got. */
export interface Swarm {
  seeds: number
  leechers: number
  downloaded: number
  /** Below 1 for a dead swarm: nobody has the rest, so the download stalls there. */
  maxProgress: number
  /** How many peers may be connected at once. */
  pool: number
}

/** A peer the torrent can be connected to; whether it is connected right now follows a duty cycle (peers.ts). */
export interface PoolPeer {
  ip: string
  port: number
  client: string
  peerIdClient: string
  country: string
  countryCode: string
  utp: boolean
  incoming: boolean
  /** 0 plain, 1 encrypted handshake, 2 fully encrypted. */
  encryption: 0 | 1 | 2
  source: 'tracker' | 'dht' | 'pex' | 'lsd' | 'manual'
  /** An I2P peer's destination ("….b32.i2p"): it has no IP address or port (ip/port are placeholders). */
  i2p?: string
  seed: boolean
  /** Progress at time 0 and per second (leechers). */
  p0: number
  rate: number
  period: number
  phase: number
  duty: number
  weight: number
}

/** Transfer with a connected peer since it connected. */
export interface PeerLive {
  downloaded: number
  uploaded: number
  dlspeed: number
  upspeed: number
}

/** The `info` dictionary a torrent was made from, kept so torrents/export produces the same info-hash. */
export type InfoSource =
  | { kind: 'generated'; name: string; pieceLength: number; files: { path: string[]; length: number }[] | null; length: number; private: boolean }
  | { kind: 'raw'; bytes: Uint8Array }

export interface MockTorrent {
  hash: string
  infohashV1: string
  infohashV2: string
  name: string
  hasMetadata: boolean
  files: MockFile[]
  /** Files a magnet will turn out to have, once its metadata "arrives" at `metaAt`. */
  pendingFiles: MockFile[] | null
  metaAt: number
  pieceLength: number
  info: InfoSource | null
  private: boolean
  comment: string
  createdBy: string
  creationDate: number
  trackers: MockTracker[]
  webSeeds: string[]
  announceList: string[][]

  category: string
  tags: Set<string>
  savePath: string
  downloadPath: string
  autoTmm: boolean

  addedOn: number
  completionOn: number
  seenComplete: number
  lastActivity: number
  timeActive: number
  seedingTime: number
  /** Seconds without traffic while seeding (for the inactive seeding limit). */
  inactiveFor: number

  mode: RunMode
  /** Set by the queueing system each tick. */
  queued: boolean
  error: string | null
  missing: boolean
  op: Op | null
  stopCondition: 'None' | 'MetadataReceived' | 'FilesChecked'

  seqDl: boolean
  firstLastPiecePrio: boolean
  superSeeding: boolean
  dlLimit: number
  upLimit: number
  /** -2 = global, -1 = none. */
  ratioLimit: number
  seedingTimeLimit: number
  inactiveSeedingTimeLimit: number
  shareLimitAction: ShareLimitAction
  shareLimitsMode: ShareLimitsMode

  downloaded: number
  uploaded: number
  downloadedSession: number
  uploadedSession: number
  wasted: number
  dlspeed: number
  upspeed: number
  /** Typical speeds for this torrent when the swarm cooperates. */
  baseDl: number
  baseUl: number
  swarm: Swarm
  seed: number
  /** Ranks seeds for the upload slots (higher first). */
  seedRank: number
  /** Next announce (Unix seconds). */
  nextAnnounce: number

  pool: PoolPeer[] | null
  extraPeers: PoolPeer[]
  live: Map<string, PeerLive>
}

export interface MockCategory extends ShareLimits {
  name: string
  savePath: string
  /** undefined = default behaviour, false = disabled, string = this path. */
  downloadPath: string | false | undefined
}
