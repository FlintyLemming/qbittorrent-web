import { createMemo, createRoot, createSignal } from 'solid-js'
import type { SortState } from '~/ui/DataTable'
import { persisted } from '~/state/persist'
import { normalizeLayout, setColumnWidth, defaultLayout, type ColumnLayout } from './columnLayout'
import { DEFAULT_FILTERS, validFilters, type Filters } from './filters'

/**
 * What the torrents page remembers between visits (localStorage "qbw.torrents.*"): filters, sort, column layout,
 * panel sizes and which sidebar sections are folded. Module-level, so leaving the page and coming back keeps them.
 */

export const SIDE_MIN = 150
export const SIDE_MAX = 420
export const DETAILS_MIN = 120

const isNum = (lo: number, hi: number) => (v: number) => Number.isFinite(v) && v >= lo && v <= hi
const isStrArray = (v: string[]) => Array.isArray(v) && v.every((x) => typeof x === 'string')
const validSort = (v: SortState) => typeof v?.col === 'string' && typeof v.desc === 'boolean'

export const [filters, setFilters] = persisted<Filters>('torrents.filters', DEFAULT_FILTERS, validFilters)
export const [sort, setSort] = persisted<SortState>('torrents.sort', { col: 'added_on', desc: true }, validSort)
// The last arguments name the keys these were kept under before (moved once).
export const [sideWidth, setSideWidth] = persisted<number>('torrents.side.width', 210, isNum(SIDE_MIN, SIDE_MAX), 'torrents.sideWidth')
export const [detailsHeight, setDetailsHeight] = persisted<number>('torrents.details.height', 240, isNum(DETAILS_MIN, 4000), 'torrents.detailsHeight')
export const [detailsOpen, setDetailsOpen] = persisted<boolean>('torrents.details.open', true, undefined, 'torrents.detailsOpen')
/** Folded sidebar sections ('status' | 'categories' | 'tags' | 'trackers') and category-tree parents ('cat:<name>'). */
export const [folded, setFolded] = persisted<string[]>('torrents.side.collapsed', [], isStrArray, 'torrents.folded')

const [storedLayout, storeLayout] = persisted<ColumnLayout>('torrents.columns', defaultLayout())
// A column being resized changes on every pointer move: the draft shows at once, storage is written once the drag pauses.
const [draft, setDraft] = createSignal<ColumnLayout | null>(null)
const stored = createRoot(() => createMemo(() => normalizeLayout(storedLayout())))

/** The column layout, normalised against the columns this version knows. */
export const columnLayout = (): ColumnLayout => draft() ?? stored()

export function setColumnLayout(l: ColumnLayout): void {
  clearTimeout(widthTimer)
  setDraft(null)
  storeLayout(l)
}

let widthTimer: ReturnType<typeof setTimeout> | undefined
export function resizeColumn(id: string, width: number): void {
  const next = setColumnWidth(columnLayout(), id, width)
  if (next === columnLayout()) return
  setDraft(next)
  clearTimeout(widthTimer)
  widthTimer = setTimeout(() => setColumnLayout(next), 250)
}

export const toggleFolded = (id: string): void =>
  setFolded((f) => (f.includes(id) ? f.filter((x) => x !== id) : [...f, id]))
