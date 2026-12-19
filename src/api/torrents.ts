import type {
  Category,
  ShareLimitAction,
  ShareLimitsMode,
  FilePriority,
  PieceState,
  Torrent,
  TorrentFile,
  TorrentProperties,
  Tracker,
  WebSeed,
} from './types'
import { getJSON, joinHashes, post, postBlob, postForm, postJSON } from './http'
import { apiAtLeast, usesStop } from './version'

type Hashes = readonly string[] | 'all'

// ---- Reading ----

export interface InfoQuery {
  filter?: string
  category?: string
  tag?: string
  sort?: string
  reverse?: boolean
  limit?: number
  offset?: number
  hashes?: string[]
  private?: boolean
}

export const info = (q: InfoQuery = {}): Promise<Torrent[]> =>
  getJSON<Torrent[]>('torrents/info', { ...q, hashes: q.hashes?.join('|') })
export const properties = (hash: string, signal?: AbortSignal): Promise<TorrentProperties> =>
  getJSON<TorrentProperties>('torrents/properties', { hash }, signal)
export const trackers = (hash: string, signal?: AbortSignal): Promise<Tracker[]> => getJSON<Tracker[]>('torrents/trackers', { hash }, signal)
export const webseeds = (hash: string, signal?: AbortSignal): Promise<WebSeed[]> => getJSON<WebSeed[]>('torrents/webseeds', { hash }, signal)
export const files = (hash: string, signal?: AbortSignal): Promise<TorrentFile[]> => getJSON<TorrentFile[]>('torrents/files', { hash }, signal)
export const pieceStates = (hash: string, signal?: AbortSignal): Promise<PieceState[]> => getJSON<PieceState[]>('torrents/pieceStates', { hash }, signal)
export const pieceHashes = (hash: string): Promise<string[]> => getJSON<string[]>('torrents/pieceHashes', { hash })
export const categories = (): Promise<Record<string, Category>> => getJSON('torrents/categories')
export const tags = (): Promise<string[]> => getJSON('torrents/tags')
/** hash → limit (bytes/s, 0 unlimited) */
export const downloadLimits = (hashes: Hashes): Promise<Record<string, number>> => postJSON('torrents/downloadLimit', { hashes: joinHashes(hashes) })
export const uploadLimits = (hashes: Hashes): Promise<Record<string, number>> => postJSON('torrents/uploadLimit', { hashes: joinHashes(hashes) })
/** The .torrent file of a torrent with metadata. */
export const exportTorrent = (hash: string): Promise<Blob> => postBlob('torrents/export', { hash })

// ---- Adding ----

export interface AddOptions {
  /** Links, one per line: magnet:, http(s):// .torrent URLs, bare info-hashes. */
  urls?: string
  torrents?: File[]
  savepath?: string
  downloadPath?: string
  useDownloadPath?: boolean
  category?: string
  tags?: string[]
  /** Skip the hash check (sent as `skip_checking` and, for API 2.16+, `seedMode`). */
  skip_checking?: boolean
  /** Added stopped (sent as both `stopped` and the pre-5.0 `paused`). */
  stopped?: boolean
  /** 'Original' | 'Subfolder' | 'NoSubfolder' */
  contentLayout?: string
  rename?: string
  upLimit?: number
  dlLimit?: number
  ratioLimit?: number
  seedingTimeLimit?: number
  inactiveSeedingTimeLimit?: number
  /** API 2.12+: 'Default' | 'Stop' | 'Remove' | 'RemoveWithContent' | 'EnableSuperSeeding'. */
  shareLimitAction?: ShareLimitAction
  /** API 2.15.3+: 'Default' | 'MatchAny' | 'MatchAll'. */
  shareLimitsMode?: ShareLimitsMode
  autoTMM?: boolean
  sequentialDownload?: boolean
  firstLastPiecePrio?: boolean
  addToTopOfQueue?: boolean
  /** 'None' | 'MetadataReceived' | 'FilesChecked' */
  stopCondition?: string
}

/**
 * torrents/add. Before Web API 2.14: 200 "Ok.", or "Fails." when nothing could be added. Since: JSON counts
 * ({success_count, failure_count, pending_count, added_torrent_ids}; 202 while some are still pending) and 409 when
 * nothing could be added. Resolves to the answer's text either way.
 */
export async function add(o: AddOptions): Promise<string> {
  const form = new FormData()
  const set = (k: string, v: string | number | boolean | undefined) => {
    if (v !== undefined && v !== '') form.append(k, String(v))
  }
  set('urls', o.urls?.trim())
  for (const f of o.torrents ?? []) form.append('torrents', f, f.name)
  set('savepath', o.savepath)
  set('downloadPath', o.downloadPath)
  set('useDownloadPath', o.useDownloadPath)
  set('category', o.category)
  if (o.tags?.length) set('tags', o.tags.join(','))
  set('skip_checking', o.skip_checking)
  // 2.16 replaced skip_checking with seedMode; each server ignores the name it does not know.
  set('seedMode', o.skip_checking)
  if (o.stopped !== undefined) {
    set('stopped', o.stopped)
    set('paused', o.stopped)
  }
  set('contentLayout', o.contentLayout)
  set('rename', o.rename)
  set('upLimit', o.upLimit)
  set('dlLimit', o.dlLimit)
  set('ratioLimit', o.ratioLimit)
  set('seedingTimeLimit', o.seedingTimeLimit)
  set('inactiveSeedingTimeLimit', o.inactiveSeedingTimeLimit)
  set('shareLimitAction', o.shareLimitAction)
  set('shareLimitsMode', o.shareLimitsMode)
  set('autoTMM', o.autoTMM)
  set('sequentialDownload', o.sequentialDownload)
  set('firstLastPiecePrio', o.firstLastPiecePrio)
  set('addToTopOfQueue', o.addToTopOfQueue)
  set('stopCondition', o.stopCondition)
  return postForm('torrents/add', form)
}

// ---- Acting on torrents ----

const act = (endpoint: string, hashes: Hashes, extra: Record<string, string | number | boolean> = {}) =>
  post(`torrents/${endpoint}`, { hashes: joinHashes(hashes), ...extra })

export const start = (hashes: Hashes) => act(usesStop() ? 'start' : 'resume', hashes)
export const stop = (hashes: Hashes) => act(usesStop() ? 'stop' : 'pause', hashes)
export const remove = (hashes: Hashes, deleteFiles: boolean) => act('delete', hashes, { deleteFiles })
export const recheck = (hashes: Hashes) => act('recheck', hashes)
export const reannounce = (hashes: Hashes) => act('reannounce', hashes)
export const setForceStart = (hashes: Hashes, value: boolean) => act('setForceStart', hashes, { value })
export const setSuperSeeding = (hashes: Hashes, value: boolean) => act('setSuperSeeding', hashes, { value })
export const setAutoManagement = (hashes: Hashes, enable: boolean) => act('setAutoManagement', hashes, { enable })
/** Flips each torrent's own setting (not set to a value). */
export const toggleSequentialDownload = (hashes: Hashes) => act('toggleSequentialDownload', hashes)
export const toggleFirstLastPiecePrio = (hashes: Hashes) => act('toggleFirstLastPiecePrio', hashes)
export const increasePrio = (hashes: Hashes) => act('increasePrio', hashes)
export const decreasePrio = (hashes: Hashes) => act('decreasePrio', hashes)
export const topPrio = (hashes: Hashes) => act('topPrio', hashes)
export const bottomPrio = (hashes: Hashes) => act('bottomPrio', hashes)
export const setCategory = (hashes: Hashes, category: string) => act('setCategory', hashes, { category })
export const addTags = (hashes: Hashes, tagList: string[]) => act('addTags', hashes, { tags: tagList.join(',') })
export const removeTags = (hashes: Hashes, tagList: string[]) => act('removeTags', hashes, { tags: tagList.join(',') })
/** Bytes/s, 0 = unlimited. */
export const setDownloadLimit = (hashes: Hashes, limit: number) => act('setDownloadLimit', hashes, { limit: Math.max(0, Math.round(limit)) })
export const setUploadLimit = (hashes: Hashes, limit: number) => act('setUploadLimit', hashes, { limit: Math.max(0, Math.round(limit)) })
/**
 * -2 = use the global limit, -1 = no limit; ratio as a float, times in minutes. API 2.12 made `shareLimitAction` and
 * 2.15.3 `shareLimitsMode` required ("Default" keeps the global setting); older servers ignore them.
 */
export const setShareLimits = (
  hashes: Hashes,
  ratioLimit: number,
  seedingTimeLimit: number,
  inactiveSeedingTimeLimit: number,
  o: { action?: ShareLimitAction; mode?: ShareLimitsMode } = {},
) =>
  act('setShareLimits', hashes, {
    ratioLimit,
    seedingTimeLimit,
    inactiveSeedingTimeLimit,
    shareLimitAction: o.action ?? 'Default',
    shareLimitsMode: o.mode ?? 'Default',
  })
export const setLocation = (hashes: Hashes, location: string) => act('setLocation', hashes, { location })
/** API 2.8.4+ */
export const setSavePath = (hashes: Hashes, path: string) => post('torrents/setSavePath', { id: joinHashes(hashes), path })
export const setDownloadPath = (hashes: Hashes, path: string) => post('torrents/setDownloadPath', { id: joinHashes(hashes), path })

export const rename = (hash: string, name: string) => post('torrents/rename', { hash, name })
export const renameFile = (hash: string, oldPath: string, newPath: string) => post('torrents/renameFile', { hash, oldPath, newPath })
export const renameFolder = (hash: string, oldPath: string, newPath: string) => post('torrents/renameFolder', { hash, oldPath, newPath })
/** File indexes, as torrents/files gives them. */
export const setFilePriority = (hash: string, ids: number[], priority: FilePriority) =>
  post('torrents/filePrio', { hash, id: ids.join('|'), priority })

// ---- Trackers, peers, web seeds ----

/** One URL per line. */
export const addTrackers = (hash: string, urls: string[]) => post('torrents/addTrackers', { hash, urls: urls.join('\n') })
/** What an edit of a tracker changes: its URL, its tier (API 2.13+), or both. */
export interface TrackerChange {
  newUrl?: string
  tier?: number
}

/**
 * torrents/editTracker. Before Web API 2.13 it takes `origUrl` and a required `newUrl`; since, `url` with `newUrl`
 * and / or `tier` (0–255), each optional, so only what changed is sent. An older server given only a tier: nothing to do.
 */
export function editTracker(hash: string, url: string, change: TrackerChange): Promise<string> {
  if (apiAtLeast('2.13.0')) return post('torrents/editTracker', { hash, url, newUrl: change.newUrl, tier: change.tier })
  if (change.newUrl === undefined) return Promise.resolve('')
  return post('torrents/editTracker', { hash, origUrl: url, newUrl: change.newUrl })
}

/**
 * Tracker URLs in a "|"-joined `urls` field. qBittorrent 5.1 (Web API 2.11.4) and later percent-decode each one, as its
 * own WebUI encodes them; earlier servers take them as they are (a plain URL reads the same either way).
 */
const trackerUrls = (urls: readonly string[]): string => (apiAtLeast('2.11.4') ? urls.map(encodeURIComponent) : urls).join('|')

export const removeTrackers = (hash: string, urls: string[]) => post('torrents/removeTrackers', { hash, urls: trackerUrls(urls) })

/** torrents/reannounce to some of a torrent's trackers (Web API 2.11.10+; the server reads `urls`, not `trackers`). */
export const reannounceTrackers = (hash: string, urls: readonly string[]): Promise<string> =>
  post('torrents/reannounce', { hashes: hash, urls: urls.map(encodeURIComponent).join('|') })

/** torrents/pieceAvailability (Web API 2.15.1+): how many connected peers have each piece. */
export const pieceAvailability = (hash: string, signal?: AbortSignal): Promise<number[]> =>
  getJSON<number[]>('torrents/pieceAvailability', { hash }, signal)
/** "ip:port" each */
export const addPeers = (hashes: Hashes, peers: string[]) => post('torrents/addPeers', { hashes: joinHashes(hashes), peers: peers.join('|') })
/** API 2.9.?+ (4.6) */
export const addWebSeeds = (hash: string, urls: string[]) => post('torrents/addWebSeeds', { hash, urls: urls.join('|') })
export const editWebSeed = (hash: string, origUrl: string, newUrl: string) => post('torrents/editWebSeed', { hash, origUrl, newUrl })
export const removeWebSeeds = (hash: string, urls: string[]) => post('torrents/removeWebSeeds', { hash, urls: urls.join('|') })

// ---- Categories and tags ----

export const createCategory = (category: string, savePath: string, downloadPath?: string) =>
  post('torrents/createCategory', { category, savePath, downloadPath, downloadPathEnabled: downloadPath === undefined ? undefined : !!downloadPath })
/**
 * `downloadPath`: a path, '' for none, undefined to leave it, null for the global setting. Since Web API 2.16.2 the
 * server keeps whatever a request leaves out; an empty `downloadPathEnabled` means "the global setting" to every version.
 */
export const editCategory = (category: string, savePath: string, downloadPath?: string | null) =>
  post('torrents/editCategory', {
    category,
    savePath,
    downloadPath: downloadPath ?? undefined,
    downloadPathEnabled: downloadPath === null ? '' : downloadPath === undefined ? undefined : !!downloadPath,
  })
/** Names, joined by newlines as the API wants. */
export const removeCategories = (names: string[]) => post('torrents/removeCategories', { categories: names.join('\n') })
export const createTags = (names: string[]) => post('torrents/createTags', { tags: names.join(',') })
export const deleteTags = (names: string[]) => post('torrents/deleteTags', { tags: names.join(',') })
