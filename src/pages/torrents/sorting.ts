import type { ShareLimitAction, ShareLimitsMode, Torrent, TorrentState } from '~/api/types'
import { tagList, trackerHost } from '~/lib/torrent'

export type SortValue = number | string

const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' })
export const compareText = collator.compare

/** States in the order a "state" sort lists them: busy first, then waiting, stopped, broken. */
const STATE_ORDER: TorrentState[] = [
  'downloading',
  'forcedDL',
  'metaDL',
  'forcedMetaDL',
  'uploading',
  'forcedUP',
  'stalledDL',
  'stalledUP',
  'checkingDL',
  'checkingUP',
  'checkingResumeData',
  'allocating',
  'moving',
  'queuedDL',
  'queuedUP',
  'stoppedDL',
  'stoppedUP',
  'missingFiles',
  'error',
  'unknown',
]
const STATE_RANK = new Map(STATE_ORDER.map((s, i) => [s, i]))

/** Share limit settings in the order qBittorrent's own dialog lists them ("Default", which follows the category or the global setting, first). */
const MODE_RANK: Record<ShareLimitsMode, number> = { Default: 0, MatchAny: 1, MatchAll: 2 }
const ACTION_RANK: Record<ShareLimitAction, number> = { Default: 0, Stop: 1, Remove: 2, RemoveWithContent: 3, EnableSuperSeeding: 4 }

const num = (v: number | undefined): number => (typeof v === 'number' && Number.isFinite(v) ? v : -1)

/** Older servers send 0xffffffff (unsigned -1) for a date that never was; qBittorrent's own WebUI checks for both. */
export const NEVER_U32 = 0xffffffff
/** A Unix time, or -1 for never (0, negative, or the unsigned -1). */
export const when = (v: number | undefined): number => {
  const x = num(v)
  return x <= 0 || x >= NEVER_U32 ? -1 : x
}
/** Last after every real value, ascending. */
const LAST = Number.MAX_SAFE_INTEGER

/**
 * What each sortable column sorts by. Columns not listed here (and `name`, which the caller ranks once) are not
 * sortable. Unknown values sort as -1, so they gather at one end.
 */
export const SORT_KEYS: Record<string, (t: Torrent) => SortValue> = {
  size: (t) => num(t.size),
  total_size: (t) => num(t.total_size),
  progress: (t) => num(t.progress),
  state: (t) => STATE_RANK.get(t.state) ?? STATE_ORDER.length,
  num_seeds: (t) => num(t.num_seeds) * 1e7 + Math.max(0, num(t.num_complete)),
  num_leechs: (t) => num(t.num_leechs) * 1e7 + Math.max(0, num(t.num_incomplete)),
  dlspeed: (t) => num(t.dlspeed),
  upspeed: (t) => num(t.upspeed),
  eta: (t) => num(t.eta),
  ratio: (t) => num(t.ratio),
  category: (t) => t.category ?? '',
  tags: (t) => tagList(t.tags).join(', '),
  added_on: (t) => when(t.added_on),
  completion_on: (t) => when(t.completion_on),
  tracker: (t) => trackerHost(t.tracker ?? ''),
  // Unlimited (0 / -1, shown ∞) after every limit.
  dl_limit: (t) => (t.dl_limit > 0 ? t.dl_limit : LAST),
  up_limit: (t) => (t.up_limit > 0 ? t.up_limit : LAST),
  downloaded: (t) => num(t.downloaded),
  uploaded: (t) => num(t.uploaded),
  downloaded_session: (t) => num(t.downloaded_session),
  uploaded_session: (t) => num(t.uploaded_session),
  amount_left: (t) => num(t.amount_left),
  time_active: (t) => num(t.time_active),
  save_path: (t) => t.save_path ?? '',
  completed: (t) => num(t.completed),
  // -2 is the global limit (shown 全局, first), -1 none (shown ∞, after every ratio).
  ratio_limit: (t) => (t.ratio_limit === -2 ? -1 : t.ratio_limit < 0 ? LAST : num(t.ratio_limit)),
  share_limits_mode: (t) => (t.share_limits_mode ? (MODE_RANK[t.share_limits_mode] ?? LAST) : -1),
  share_limit_action: (t) => (t.share_limit_action ? (ACTION_RANK[t.share_limit_action] ?? LAST) : -1),
  seen_complete: (t) => when(t.seen_complete),
  last_activity: (t) => when(t.last_activity),
  availability: (t) => num(t.availability),
  // Not queued ("*") after every queue position.
  priority: (t) => (t.priority > 0 ? t.priority : LAST),
  popularity: (t) => num(t.popularity),
  reannounce: (t) => num(t.reannounce),
  infohash_v1: (t) => t.infohash_v1 ?? '',
  infohash_v2: (t) => t.infohash_v2 ?? '',
}

/** Each hash's place in name order (natural, case-insensitive): computed when names change, not on every refresh. */
export function nameRanks(list: readonly Pick<Torrent, 'hash' | 'name'>[]): Map<string, number> {
  const sorted = [...list].sort((a, b) => compareText(a.name, b.name) || (a.hash < b.hash ? -1 : a.hash > b.hash ? 1 : 0))
  return new Map(sorted.map((t, i) => [t.hash, i]))
}

const cmp = (a: SortValue, b: SortValue): number =>
  typeof a === 'number' && typeof b === 'number' ? a - b : compareText(String(a), String(b))

/**
 * Sorts by `key` (descending when `desc`), ties broken by name order ascending, so equal rows never trade places between
 * refreshes. Keys are read once per item (decorate–sort–undecorate): 5,000 torrents sort in a few milliseconds.
 */
export function sortBy<T>(list: readonly T[], key: (t: T) => SortValue, desc: boolean, rank: (t: T) => number): T[] {
  const dir = desc ? -1 : 1
  const items = list.map((t) => ({ t, k: key(t), r: rank(t) }))
  items.sort((a, b) => dir * cmp(a.k, b.k) || a.r - b.r)
  return items.map((x) => x.t)
}

/** Sorts torrents by a column id; `name` (and any unknown id) sorts by name rank. */
export function sortTorrents(list: readonly Torrent[], col: string, desc: boolean, rank: (t: Torrent) => number): Torrent[] {
  const key = SORT_KEYS[col]
  if (!key) return sortBy(list, rank, desc, rank)
  return sortBy(list, key, desc, rank)
}

/** Same items in the same order: the table keeps its rows. */
export function sameOrder<T>(a: readonly T[], b: readonly T[]): boolean {
  if (a === b) return true
  if (a.length !== b.length) return false
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false
  return true
}
