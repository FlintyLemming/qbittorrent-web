/**
 * qBittorrent Web API v2 shapes (https://github.com/qbittorrent/qBittorrent/wiki/WebUI-API-(qBittorrent-5.0)).
 * Fields added in later API versions are optional. Paused states are normalised to their 5.0 names ("stopped") when data
 * enters the app (src/state/sync.ts), so the UI only ever sees TorrentState.
 */

export type TorrentState =
  | 'error'
  | 'missingFiles'
  | 'uploading'
  | 'stoppedUP'
  | 'queuedUP'
  | 'stalledUP'
  | 'checkingUP'
  | 'forcedUP'
  | 'allocating'
  | 'downloading'
  | 'metaDL'
  | 'forcedMetaDL'
  | 'stoppedDL'
  | 'queuedDL'
  | 'stalledDL'
  | 'checkingDL'
  | 'forcedDL'
  | 'checkingResumeData'
  | 'moving'
  | 'unknown'

/** API 2.12+: what happens when a share limit is reached ("Default" follows the global setting). */
export type ShareLimitAction = 'Default' | 'Stop' | 'Remove' | 'RemoveWithContent' | 'EnableSuperSeeding'
/** API 2.15.3+: whether any limit or all of them must be reached. */
export type ShareLimitsMode = 'Default' | 'MatchAny' | 'MatchAll'

/** One torrent, as torrents/info and sync/maindata return it (`hash` is added for maindata, which keys by it). */
export interface Torrent {
  hash: string
  name: string
  added_on: number
  amount_left: number
  auto_tmm: boolean
  availability: number
  category: string
  comment?: string
  completed: number
  completion_on: number
  content_path: string
  dl_limit: number
  dlspeed: number
  download_path?: string
  downloaded: number
  downloaded_session: number
  eta: number
  f_l_piece_prio: boolean
  force_start: boolean
  has_metadata?: boolean
  inactive_seeding_time_limit?: number
  infohash_v1?: string
  infohash_v2?: string
  last_activity: number
  magnet_uri: string
  max_inactive_seeding_time?: number
  max_ratio: number
  max_seeding_time: number
  num_complete: number
  num_incomplete: number
  num_leechs: number
  num_seeds: number
  popularity?: number
  priority: number
  private?: boolean
  progress: number
  ratio: number
  ratio_limit: number
  reannounce?: number
  root_path?: string
  save_path: string
  seeding_time: number
  seeding_time_limit: number
  seen_complete: number
  seq_dl: boolean
  /** API 2.12+ / 2.15.3+ */
  share_limit_action?: ShareLimitAction
  share_limits_mode?: ShareLimitsMode
  /** API 2.11.7+ (qBittorrent 5.2+): a tracker answers with a warning / an error / another announce error (null before the first announce). */
  has_tracker_warning?: boolean | null
  has_tracker_error?: boolean | null
  has_other_announce_error?: boolean | null
  size: number
  state: TorrentState
  super_seeding: boolean
  /** Comma-separated ("a, b"): use tagList() from src/lib/torrent.ts. */
  tags: string
  time_active: number
  total_size: number
  tracker: string
  trackers_count?: number
  up_limit: number
  uploaded: number
  uploaded_session: number
  upspeed: number
}

export interface Category {
  name: string
  savePath: string
  /** null since API 2.11.10 when the category has none. */
  download_path?: string | false | null
  /** API 2.16.2+: the category's own share limits. */
  ratio_limit?: number
  seeding_time_limit?: number
  inactive_seeding_time_limit?: number
  share_limit_action?: ShareLimitAction
  share_limits_mode?: ShareLimitsMode
}

export type ConnectionStatus = 'connected' | 'firewalled' | 'disconnected'

export interface ServerState {
  alltime_dl: number
  alltime_ul: number
  average_time_queue: number
  connection_status: ConnectionStatus
  dht_nodes: number
  dl_info_data: number
  dl_info_speed: number
  dl_rate_limit: number
  free_space_on_disk: number
  global_ratio: string
  last_external_address_v4?: string
  last_external_address_v6?: string
  queued_io_jobs: number
  queueing: boolean
  read_cache_hits: string
  read_cache_overload: string
  refresh_interval: number
  total_buffers_size: number
  total_peer_connections: number
  total_queued_size: number
  total_wasted_session: number
  up_info_data: number
  up_info_speed: number
  up_rate_limit: number
  use_alt_speed_limits: boolean
  /** Gone in API 2.15 (subcategories are always on there): use subcategoriesOn() from src/state/sync.ts. */
  use_subcategories?: boolean
  /** API 2.16.2+: true while the whole session is paused (transfer/pauseSession) — qBittorrent sends isPaused(). */
  session_state?: boolean
  /** API 2.16.0+ */
  request_latency?: number
  queued_tracker_announces?: number
  write_cache_overload: string
}

/** sync/maindata: a full snapshot (`full_update`) or the changes since `rid`. */
export interface MainData {
  rid: number
  full_update?: boolean
  torrents?: Record<string, Partial<Omit<Torrent, 'state'>> & { state?: string }>
  torrents_removed?: string[]
  categories?: Record<string, Partial<Category>>
  categories_removed?: string[]
  tags?: string[]
  tags_removed?: string[]
  /** API 2.10+: tracker URL → hashes of the torrents announcing to it. */
  trackers?: Record<string, string[]>
  trackers_removed?: string[]
  server_state?: Partial<ServerState>
}

export interface TransferInfo {
  dl_info_speed: number
  dl_info_data: number
  up_info_speed: number
  up_info_data: number
  dl_rate_limit: number
  up_rate_limit: number
  dht_nodes: number
  connection_status: ConnectionStatus
  queueing?: boolean
  use_alt_speed_limits?: boolean
  refresh_interval?: number
}

/** torrents/properties */
export interface TorrentProperties {
  hash?: string
  name?: string
  addition_date: number
  comment: string
  completion_date: number
  created_by: string
  creation_date: number
  dl_limit: number
  dl_speed: number
  dl_speed_avg: number
  download_path?: string
  eta: number
  infohash_v1?: string
  infohash_v2?: string
  isPrivate?: boolean
  is_private?: boolean
  last_seen: number
  nb_connections: number
  nb_connections_limit: number
  peers: number
  peers_total: number
  piece_size: number
  pieces_have: number
  pieces_num: number
  popularity?: number
  reannounce: number
  save_path: string
  seeding_time: number
  seeds: number
  seeds_total: number
  share_ratio: number
  time_elapsed: number
  total_downloaded: number
  total_downloaded_session: number
  total_size: number
  total_uploaded: number
  total_uploaded_session: number
  total_wasted: number
  up_limit: number
  up_speed: number
  up_speed_avg: number
  /** API 2.15.1+: distributed copies of the selected files. */
  availability?: number
  has_metadata?: boolean
  private?: boolean | null
  progress?: number
}

/** 0 disabled (DHT/PeX/LSD rows), 1 not contacted, 2 working, 3 updating, 4 not working; 5.1+: 5 tracker error, 6 unreachable. */
export type TrackerStatus = 0 | 1 | 2 | 3 | 4 | 5 | 6

export interface Tracker {
  url: string
  status: TrackerStatus
  tier: number | string
  num_peers: number
  num_seeds: number
  num_leeches: number
  num_downloaded: number
  msg: string
  /** API 2.13+ (status 3 "updating" is gone there: this flag says it) */
  updating?: boolean
  next_announce?: number
  min_announce?: number
  endpoints?: { name: string; updating?: boolean; status: TrackerStatus; msg: string; bt_version?: number; num_peers: number; num_seeds: number; num_leeches: number; num_downloaded: number; next_announce?: number; min_announce?: number }[]
}

export interface WebSeed {
  url: string
}

/** 0 do not download, 1 normal, 6 high, 7 maximal. */
export type FilePriority = 0 | 1 | 6 | 7

export interface TorrentFile {
  index: number
  name: string
  size: number
  progress: number
  priority: FilePriority
  is_seed?: boolean
  piece_range: [number, number]
  availability: number
}

/** 0 not downloaded, 1 downloading, 2 downloaded. */
export type PieceState = 0 | 1 | 2

export interface Peer {
  client: string
  connection: string
  country?: string
  country_code?: string
  dl_speed: number
  downloaded: number
  files: string
  flags: string
  flags_desc: string
  /** Absent for I2P peers (API 2.13+), which carry `i2p_dest` instead. */
  ip: string
  port: number
  i2p_dest?: string
  /** API 2.15.1+ when peer host name resolution is on. */
  host_name?: string
  /** API 2.16.0+: this peer's share of our progress. */
  contribution?: number
  progress: number
  relevance: number
  up_speed: number
  uploaded: number
  peer_id_client?: string
}

/** sync/torrentPeers: keyed by "ip:port". */
export interface PeersData {
  rid: number
  full_update?: boolean
  peers?: Record<string, Partial<Peer>>
  peers_removed?: string[]
  show_flags?: boolean
}

/** 1 normal, 2 info, 4 warning, 8 critical. */
export type LogType = 1 | 2 | 4 | 8

export interface LogEntry {
  id: number
  message: string
  timestamp: number
  type: LogType
}

export interface PeerLogEntry {
  id: number
  ip: string
  timestamp: number
  blocked: boolean
  reason: string
}

export interface BuildInfo {
  qt: string
  libtorrent: string
  boost: string
  openssl: string
  zlib: string
  bitness: number
  platform?: string
}

/** app/preferences: hundreds of keys; the ones the settings pages use are typed in src/pages/settings. */
export type Preferences = Record<string, unknown>

export interface RssArticle {
  id: string
  date: string
  title: string
  author?: string
  description?: string
  torrentURL?: string
  link?: string
  isRead?: boolean
}

export interface RssFeed {
  uid: string
  url: string
  title?: string
  lastBuildDate?: string
  isLoading?: boolean
  hasError?: boolean
  articles?: RssArticle[]
}

/** rss/items: folders nest; a feed is recognised by its `uid`. */
export interface RssFolder {
  [name: string]: RssFeed | RssFolder
}

export interface RssRule {
  enabled: boolean
  priority?: number
  useRegex: boolean
  mustContain: string
  mustNotContain: string
  episodeFilter: string
  affectedFeeds: string[]
  lastMatch: string
  ignoreDays: number
  smartFilter: boolean
  previouslyMatchedEpisodes: string[]
  /** API 2.8.17+ (4.6): the add-torrent options for matches. */
  torrentParams?: Record<string, unknown>
  /** Older fields, still accepted. */
  savePath?: string
  assignedCategory?: string
  addPaused?: boolean | null
  torrentContentLayout?: string | null
}

export interface SearchPlugin {
  enabled: boolean
  fullName: string
  name: string
  supportedCategories: { id: string; name: string }[]
  url: string
  version: string
}

export interface SearchStatus {
  id: number
  status: 'Running' | 'Stopped'
  total: number
}

export interface SearchResult {
  descrLink: string
  fileName: string
  fileSize: number
  fileUrl: string
  nbLeechers: number
  nbSeeders: number
  siteUrl: string
  engineName?: string
  pubDate?: number
}

export interface SearchResults {
  results: SearchResult[]
  status: 'Running' | 'Stopped'
  total: number
}

/** app/getDirectoryContent (5.0+) */
export type DirectoryMode = 'all' | 'dirs' | 'files'
