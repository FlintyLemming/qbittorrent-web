/**
 * Pure helpers for search results: filtering, sorting, the engine column, link safety and the install dialog's input.
 * Plugins are third-party scripts, so every link they hand back is checked before it becomes an href.
 */
import type { SearchResult } from '~/api/types'
import type { SortState } from '~/ui/DataTable'

/** A result with the key it keeps in its job: its arrival index (a job's results are only ever appended). */
export interface ResultRow {
  key: string
  r: SearchResult
}

export const SIZE_UNITS = ['KiB', 'MiB', 'GiB', 'TiB'] as const
export type SizeUnit = (typeof SIZE_UNITS)[number]
const POW: Record<SizeUnit, number> = { KiB: 1, MiB: 2, GiB: 3, TiB: 4 }

/** The filter row's fields as typed (kept as text so a half-typed "1." stays in the box). */
export interface RangeFilter {
  minSize: string
  minUnit: SizeUnit
  maxSize: string
  maxUnit: SizeUnit
  minSeeds: string
}

export const NO_RANGE: RangeFilter = { minSize: '', minUnit: 'MiB', maxSize: '', maxUnit: 'GiB', minSeeds: '' }

const isUnit = (v: unknown): v is SizeUnit => typeof v === 'string' && (SIZE_UNITS as readonly string[]).includes(v)

/** Shape check for the persisted filter (a hand-edited or older entry falls back to no filter). */
export function isRangeFilter(v: unknown): v is RangeFilter {
  if (!v || typeof v !== 'object') return false
  const o = v as Record<string, unknown>
  return (
    typeof o.minSize === 'string' && typeof o.maxSize === 'string' && typeof o.minSeeds === 'string' && isUnit(o.minUnit) && isUnit(o.maxUnit)
  )
}

/** A typed non-negative number ("1.5", "1,5"): null when blank, NaN when it is not one. */
export function parseAmount(s: string): number | null {
  const v = s.trim().replace(',', '.')
  if (!v) return null
  const n = Number(v)
  return Number.isFinite(n) && n >= 0 ? n : NaN
}

export const validAmount = (s: string): boolean => !Number.isNaN(parseAmount(s))

const usable = (s: string): number | null => {
  const n = parseAmount(s)
  return n === null || Number.isNaN(n) ? null : n
}

/** Whether any size or seeder bound is in force (invalid entries are ignored, as the matcher ignores them). */
export const rangeActive = (f: RangeFilter): boolean => usable(f.minSize) !== null || usable(f.maxSize) !== null || (usable(f.minSeeds) ?? 0) > 0

/**
 * The test a result must pass: every word of `text` in its name (any case), its size within the bounds and at least
 * `minSeeds` seeders. An unknown size or seeder count (-1) fails a bound that is set: it cannot be shown to meet it.
 */
export function resultMatcher(text: string, f: RangeFilter): (r: SearchResult) => boolean {
  const terms = text.toLowerCase().split(/\s+/).filter(Boolean)
  const min = usable(f.minSize)
  const max = usable(f.maxSize)
  const minB = min === null ? null : min * 1024 ** POW[f.minUnit]
  const maxB = max === null ? null : max * 1024 ** POW[f.maxUnit]
  const seeds = usable(f.minSeeds) ?? 0
  return (r) => {
    if (terms.length) {
      const name = r.fileName.toLowerCase()
      if (!terms.every((w) => name.includes(w))) return false
    }
    if (minB !== null && !(r.fileSize >= 0 && r.fileSize >= minB)) return false
    if (maxB !== null && !(r.fileSize >= 0 && r.fileSize <= maxB)) return false
    if (seeds > 0 && !(r.nbSeeders >= seeds)) return false
    return true
  }
}

export type ResultCol = 'name' | 'size' | 'seeds' | 'leechers' | 'engine' | 'pub'
export const RESULT_COLS: readonly ResultCol[] = ['name', 'size', 'seeds', 'leechers', 'engine', 'pub']
/** Columns whose first click sorts largest first (counts, sizes, dates). */
export const DESC_FIRST: ReadonlySet<string> = new Set(['size', 'seeds', 'leechers', 'pub'])

export const DEFAULT_SORT: SortState = { col: 'seeds', desc: true }

export const isSort =
  (cols: readonly string[]) =>
  (v: SortState): boolean =>
    !!v && typeof v === 'object' && typeof v.col === 'string' && cols.includes(v.col) && typeof v.desc === 'boolean'

export const isWidths = (v: Record<string, number>): boolean =>
  !!v && typeof v === 'object' && !Array.isArray(v) && Object.values(v).every((n) => typeof n === 'number' && Number.isFinite(n))

const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' })

/** Text comparison as people expect it: case-blind, "file2" before "file10". */
export const compareText = (a: string, b: string): number => collator.compare(a, b)

function numberOf(r: SearchResult, col: ResultCol): number {
  switch (col) {
    case 'size':
      return r.fileSize
    case 'seeds':
      return r.nbSeeders
    case 'leechers':
      return r.nbLeechers
    case 'pub':
      return r.pubDate ?? 0
    default:
      return 0
  }
}

/**
 * Sorted copy. Ties (and the name column) fall back to the name, then to the arrival order, so rows never swap places
 * between polls. Unknown counts (-1) sort as the smallest.
 */
export function sortRows(rows: readonly ResultRow[], sort: SortState, engineOf: (r: SearchResult) => string): ResultRow[] {
  const dir = sort.desc ? -1 : 1
  const col = (RESULT_COLS as readonly string[]).includes(sort.col) ? (sort.col as ResultCol) : 'name'
  const byName = (a: ResultRow, b: ResultRow) => compareText(a.r.fileName, b.r.fileName) || Number(a.key) - Number(b.key)
  if (col === 'name') return [...rows].sort((a, b) => dir * byName(a, b))
  if (col === 'engine') {
    const label = new Map(rows.map((x) => [x.key, engineOf(x.r)]))
    return [...rows].sort((a, b) => dir * compareText(label.get(a.key)!, label.get(b.key)!) || byName(a, b))
  }
  return [...rows].sort((a, b) => dir * (numberOf(a.r, col) - numberOf(b.r, col)) || byName(a, b))
}

/** "example.org:8080" of a URL, '' when it is not one. */
export function hostOf(url: string): string {
  try {
    return new URL(url).host
  } catch {
    return ''
  }
}

/**
 * The engine column: the plugin's display name (5.0+ sends its id in `engineName`), else the host of the site it
 * searched (older servers only send `siteUrl`).
 */
export function engineLabel(r: SearchResult, fullNames: ReadonlyMap<string, string>): string {
  if (r.engineName) return fullNames.get(r.engineName) || r.engineName
  return hostOf(r.siteUrl) || r.siteUrl || ''
}

/** The URL when it is http(s), else undefined: a plugin's `javascript:` link must never become an href. */
export function safeLink(url: string | undefined): string | undefined {
  if (!url) return undefined
  try {
    const u = new URL(url)
    return u.protocol === 'http:' || u.protocol === 'https:' ? u.href : undefined
  } catch {
    return undefined
  }
}

/** Distinct non-empty download links of the rows, in order (magnets and http(s) links alike: the server fetches them). */
export function downloadUrls(rows: readonly ResultRow[]): string[] {
  return [...new Set(rows.map((x) => x.r.fileUrl.trim()).filter(Boolean))]
}

/** A count that may be unknown (-1). */
export const formatCount = (n: number): string => (Number.isFinite(n) && n >= 0 ? String(n) : '—')

/**
 * The install dialog's lines: links (http/https) or paths of .py files on the server, one per line. Blank lines and
 * repeats are dropped; anything else is returned in `bad`.
 */
export function parseSources(text: string): { sources: string[]; bad: string[] } {
  const lines = [...new Set(text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean))]
  const ok = (l: string) => /^https?:\/\/\S+$/i.test(l) || /\.py$/i.test(l)
  return { sources: lines.filter(ok), bad: lines.filter((l) => !ok(l)) }
}
