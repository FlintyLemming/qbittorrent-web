import { persisted } from '~/state/persist'
import type { SortState } from '~/ui/DataTable'

const NONE: SortState = { col: '', desc: false }

/**
 * A header click: ascending, then descending, then back to the table's own order (the server's tracker order, the folder
 * tree by name…). `descFirst` starts numbers high (speeds, sizes).
 */
export function cycleSort(cur: SortState | undefined, col: string, descFirst = false): SortState | undefined {
  if (cur?.col !== col) return { col, desc: descFirst }
  if (cur.desc !== descFirst) return undefined
  return { col, desc: !descFirst }
}

const validSort = (v: SortState): boolean => typeof v === 'object' && v !== null && typeof v.col === 'string' && typeof v.desc === 'boolean'
const validWidths = (v: Record<string, number>): boolean =>
  typeof v === 'object' && v !== null && !Array.isArray(v) && Object.values(v).every((w) => typeof w === 'number' && w > 0 && w < 5000)

/** A details table's column widths and sort, kept across visits ("qbw.details.<name>.*"). */
export function tableLayout(name: string, descFirst: (col: string) => boolean = () => false) {
  const [widths, setWidths] = persisted<Record<string, number>>(`details.${name}.widths`, {}, validWidths)
  const [sort, setSort] = persisted<SortState>(`details.${name}.sort`, NONE, validSort)
  return {
    widths,
    onResize: (col: string, w: number) => setWidths((p) => ({ ...p, [col]: w })),
    sort: (): SortState | undefined => (sort().col ? sort() : undefined),
    onSort: (col: string) => setSort((s) => cycleSort(s.col ? s : undefined, col, descFirst(col)) ?? NONE),
  }
}

/** The row element of `key` inside a table, for placing a keyboard-opened menu. */
export const rowEl = (table: HTMLElement | undefined, key: string | null): Element | null =>
  key === null || !table ? null : ([...table.querySelectorAll<HTMLElement>('.ft-row')].find((r) => r.dataset.key === key) ?? null)
