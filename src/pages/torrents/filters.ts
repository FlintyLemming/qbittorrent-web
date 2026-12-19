import type { Torrent } from '~/api/types'
import { categoryChain, inCategory, matchesStatus, STATUS_FILTERS, tagList, trackerHost, type StatusFilter } from '~/lib/torrent'

/**
 * The torrent list's filters, as the sidebar and the search box set them. They combine (status ∧ category ∧ tag ∧
 * tracker ∧ name). For category, tag and tracker `null` means 全部 and `''` the "none" entry (未分类 / 无标签 / 无跟踪器).
 */
export interface Filters {
  status: StatusFilter
  category: string | null
  tag: string | null
  /** A tracker host ("tracker.example.org") or one of the TRACKER_STATUSES entries ("#error"). */
  tracker: string | null
  text: string
}

/**
 * The tracker section's trouble entries (Web API 2.11.7+, qBittorrent 5.2+), in the official WebUI's order: 跟踪器错误
 * (a tracker answered with an error), 其他错误 (one could not be reached or did not work), 警告 (a working one sent a
 * message). Each goes by its maindata flag. Their filter values start with '#', which no host has.
 */
export const TRACKER_STATUSES = ['#error', '#other', '#warning'] as const
export type TrackerStatus = (typeof TRACKER_STATUSES)[number]

type TrackerFlag = 'has_tracker_error' | 'has_other_announce_error' | 'has_tracker_warning'

export const TRACKER_STATUS_FLAG: Record<TrackerStatus, TrackerFlag> = {
  '#error': 'has_tracker_error',
  '#other': 'has_other_announce_error',
  '#warning': 'has_tracker_warning',
}

export const isTrackerStatus = (v: string | null | undefined): v is TrackerStatus =>
  !!v && (TRACKER_STATUSES as readonly string[]).includes(v)

/**
 * Whether the server flags tracker trouble per torrent (Web API 2.11.7+): by version, or by a torrent carrying the flag
 * (a server that reports an older version but sends it all the same).
 */
export const hasTrackerStatuses = (apiOk: boolean, sample: Partial<Pick<Torrent, TrackerFlag>> | undefined): boolean =>
  apiOk || (sample !== undefined && sample.has_tracker_error !== undefined)

export const DEFAULT_FILTERS: Filters = { status: 'all', category: null, tag: null, tracker: null, text: '' }

const strOrNull = (v: unknown): boolean => v === null || typeof v === 'string'

/** A stored filter set is usable (localStorage can hold anything). */
export function validFilters(v: unknown): v is Filters {
  if (typeof v !== 'object' || v === null) return false
  const f = v as Record<string, unknown>
  return (
    STATUS_FILTERS.includes(f.status as StatusFilter) &&
    strOrNull(f.category) &&
    strOrNull(f.tag) &&
    strOrNull(f.tracker) &&
    typeof f.text === 'string'
  )
}

/** Anything narrower than the whole list. */
export const isFiltered = (f: Filters): boolean =>
  f.status !== 'all' || f.category !== null || f.tag !== null || f.tracker !== null || f.text.trim() !== ''

/** The fields filtering and counting read. */
export type FilterFields = Pick<
  Torrent,
  'hash' | 'name' | 'state' | 'dlspeed' | 'upspeed' | 'category' | 'tags' | 'tracker' | 'trackers_count' | TrackerFlag
>

/**
 * Tracker host → hashes of the torrents announcing there, and every hash that has a tracker at all. qBittorrent's own
 * 无跟踪器 entry goes by `trackers_count`: a torrent whose trackers all fail (an empty `tracker`) still has trackers.
 */
export interface TrackerIndex {
  hosts: Map<string, Set<string>>
  tracked: Set<string>
}

function addTo(idx: TrackerIndex, host: string, hash: string): void {
  let set = idx.hosts.get(host)
  if (!set) idx.hosts.set(host, (set = new Set()))
  set.add(hash)
  idx.tracked.add(hash)
}

type TrackerFields = Pick<Torrent, 'hash' | 'tracker' | 'trackers_count'>

/** Torrents that say they have trackers count as tracked, listed under a host or not. */
function addCounted(idx: TrackerIndex, list: readonly TrackerFields[]): void {
  for (const t of list) if ((t.trackers_count ?? 0) > 0) idx.tracked.add(t.hash)
}

/** From maindata's tracker map (URL → hashes). Hashes that are not torrents (any more) are left out. */
export function trackerIndexFromMap(
  map: Readonly<Record<string, readonly string[]>>,
  exists: (hash: string) => boolean,
  list: readonly TrackerFields[] = [],
): TrackerIndex {
  const idx: TrackerIndex = { hosts: new Map(), tracked: new Set() }
  for (const [url, hashes] of Object.entries(map)) {
    const host = trackerHost(url)
    if (!host) continue
    for (const h of hashes) if (exists(h)) addTo(idx, host, h)
  }
  addCounted(idx, list)
  return idx
}

/** Servers that send no map: each torrent's current tracker is all there is to go on for the hosts. */
export function trackerIndexFromTorrents(list: readonly TrackerFields[]): TrackerIndex {
  const idx: TrackerIndex = { hosts: new Map(), tracked: new Set() }
  for (const t of list) {
    const host = trackerHost(t.tracker)
    if (host) addTo(idx, host, t.hash)
  }
  addCounted(idx, list)
  return idx
}

/** "ubuntu iso" matches names holding both words, in any case and order (qBittorrent's own filter box). */
export function textMatcher(text: string): ((lowerName: string) => boolean) | null {
  const words = text.toLowerCase().split(/\s+/).filter(Boolean)
  if (!words.length) return null
  return (name) => words.every((w) => name.includes(w))
}

export interface FilterContext {
  subcategories: boolean
  trackers: TrackerIndex
  /** The lower-cased name (the page caches these: names rarely change, the list is filtered every refresh). */
  lowerName?: (t: FilterFields) => string
}

const lower = (t: FilterFields) => t.name.toLowerCase()

/** A predicate for one filter set; the pieces that cost something (word split, lookups) are prepared once. */
export function makePredicate(f: Filters, ctx: FilterContext): (t: FilterFields) => boolean {
  const text = textMatcher(f.text)
  const nameOf = ctx.lowerName ?? lower
  // A trouble entry goes by the torrent's flag (missing or null before qBittorrent first announced it: no trouble).
  const flag = isTrackerStatus(f.tracker) ? TRACKER_STATUS_FLAG[f.tracker] : null
  const trackerSet = f.tracker && !flag ? (ctx.trackers.hosts.get(f.tracker) ?? new Set<string>()) : null
  return (t) => {
    if (f.status !== 'all' && !matchesStatus(t, f.status)) return false
    if (f.category !== null) {
      if (f.category === '' ? !!t.category : !inCategory(t.category ?? '', f.category, ctx.subcategories)) return false
    }
    if (f.tag !== null) {
      const tags = tagList(t.tags)
      if (f.tag === '' ? tags.length > 0 : !tags.includes(f.tag)) return false
    }
    if (f.tracker !== null) {
      if (flag ? !t[flag] : trackerSet ? !trackerSet.has(t.hash) : ctx.trackers.tracked.has(t.hash)) return false
    }
    return !text || text(nameOf(t))
  }
}

export function filterTorrents<T extends FilterFields>(list: readonly T[], f: Filters, ctx: FilterContext): T[] {
  if (!isFiltered(f)) return list.slice()
  const ok = makePredicate(f, ctx)
  return list.filter(ok)
}

/** The counts beside the sidebar's entries: each over all torrents, whatever the other filters (as qBittorrent does). */
export interface SideCounts {
  total: number
  status: Record<StatusFilter, number>
  uncategorized: number
  /** With subcategories on, a category counts the torrents of those below it too. */
  categories: Map<string, number>
  untagged: number
  tags: Map<string, number>
  trackerless: number
  /** Torrents flagged with each kind of tracker trouble (all 0 on servers that send no flags). */
  trackerStatus: Record<TrackerStatus, number>
  trackers: Map<string, number>
}

const bump = (m: Map<string, number>, k: string) => m.set(k, (m.get(k) ?? 0) + 1)

export function sideCounts(list: readonly FilterFields[], ctx: Pick<FilterContext, 'subcategories' | 'trackers'>): SideCounts {
  const status = Object.fromEntries(STATUS_FILTERS.map((f) => [f, 0])) as Record<StatusFilter, number>
  const categories = new Map<string, number>()
  const tags = new Map<string, number>()
  const trackerStatus: Record<TrackerStatus, number> = { '#error': 0, '#other': 0, '#warning': 0 }
  let uncategorized = 0
  let untagged = 0
  for (const t of list) {
    for (const f of STATUS_FILTERS) if (matchesStatus(t, f)) status[f]++
    if (t.has_tracker_error) trackerStatus['#error']++
    if (t.has_other_announce_error) trackerStatus['#other']++
    if (t.has_tracker_warning) trackerStatus['#warning']++
    if (!t.category) uncategorized++
    else if (ctx.subcategories) for (const c of categoryChain(t.category)) bump(categories, c)
    else bump(categories, t.category)
    const tl = tagList(t.tags)
    if (!tl.length) untagged++
    for (const tag of tl) bump(tags, tag)
  }
  const trackers = new Map<string, number>()
  for (const [host, set] of ctx.trackers.hosts) trackers.set(host, set.size)
  let trackerless = 0
  for (const t of list) if (!ctx.trackers.tracked.has(t.hash)) trackerless++
  return { total: list.length, status, uncategorized, categories, untagged, tags, trackerless, trackerStatus, trackers }
}

/** One line of the category list: with subcategories on, parents that are no category of their own still show. */
export interface CategoryRow {
  /** Full name ("Linux/ISO"). */
  name: string
  /** What the line shows: the last segment under a parent. */
  label: string
  depth: number
  /** An actual category (not only the parent of one). */
  real: boolean
  hasChildren: boolean
}

const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' })

function comparePaths(a: string, b: string): number {
  const pa = a.split('/')
  const pb = b.split('/')
  for (let i = 0; i < Math.min(pa.length, pb.length); i++) {
    const d = collator.compare(pa[i]!, pb[i]!)
    if (d !== 0) return d
  }
  return pa.length - pb.length
}

/** The category list in display order, without the rows under a collapsed parent. */
export function categoryRows(names: readonly string[], subcategories: boolean, collapsed: ReadonlySet<string> = new Set()): CategoryRow[] {
  if (!subcategories) {
    return [...names].sort(collator.compare).map((name) => ({ name, label: name, depth: 0, real: true, hasChildren: false }))
  }
  const real = new Set(names)
  const all = new Set<string>()
  for (const n of names) for (const c of categoryChain(n)) all.add(c)
  const sorted = [...all].sort(comparePaths)
  const rows: CategoryRow[] = []
  for (const name of sorted) {
    const chain = categoryChain(name)
    // Hidden when any ancestor (not the node itself) is collapsed.
    if (chain.slice(0, -1).some((c) => collapsed.has(c))) continue
    const label = name.slice(name.lastIndexOf('/') + 1)
    rows.push({ name, label, depth: chain.length - 1, real: real.has(name), hasChildren: sorted.some((o) => o.startsWith(name + '/')) })
  }
  return rows
}

/** A category and, with subcategories on, every one below it (removing a parent removes its children too). */
export function categoryWithChildren(name: string, all: readonly string[], subcategories: boolean): string[] {
  return all.filter((n) => n === name || (subcategories && n.startsWith(name + '/')))
}

/** Categories / tags no torrent uses (the counts already include subcategories). */
export const unusedOf = (names: readonly string[], counts: ReadonlyMap<string, number>): string[] =>
  names.filter((n) => !counts.get(n))

/** The hashes one sidebar entry stands for (its menu starts or stops them), whatever the other filters. */
export function hashesFor(list: readonly FilterFields[], only: Partial<Filters>, ctx: FilterContext): string[] {
  const ok = makePredicate({ ...DEFAULT_FILTERS, ...only }, ctx)
  return list.filter(ok).map((t) => t.hash)
}
