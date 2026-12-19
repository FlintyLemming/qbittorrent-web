import { children, createMemo, For, Show, untrack, type JSX } from 'solid-js'
import { VirtualList, type VirtualListApi } from './VirtualList'

/**
 * The app's one table look (openlist-web's file table, `.ft-*` in styles/table.css): a sticky header of sortable,
 * resizable columns over virtualised fixed-height rows. Selection, keyboard and menus stay with the caller, which
 * gets the row events and says which rows are selected.
 */
export interface Column<R> {
  id: string
  /** Header text (also the column's accessible name and tooltip). */
  label: string
  /** Replaces the header button's content (a select-all box); the header then does not sort. */
  header?: () => JSX.Element
  /** Width in px; the `grow` column takes the room left over, at least this wide. */
  width: number
  grow?: boolean
  align?: 'left' | 'right' | 'center'
  /** Muted, tabular figures (sizes, dates, speeds). */
  muted?: boolean
  /** Clicking the header sorts by this column (the caller sorts). */
  sortable?: boolean
  /** Header tooltip when the label is short. */
  title?: string
  render: (row: R, index: number) => JSX.Element
  /** Native tooltip of a cell (full text of a truncated value). */
  cellTitle?: (row: R) => string | undefined
  /** Extra class on the cell. */
  class?: string
}

export interface SortState {
  col: string
  desc: boolean
}

export interface DataTableProps<R> {
  columns: Column<R>[]
  rows: readonly R[]
  rowKey: (row: R) => string
  rowHeight?: number
  /** Accessible name of the grid. */
  label: string
  /** Several rows can be selected (aria-multiselectable). */
  multiselectable?: boolean
  sort?: SortState
  onSort?: (col: string) => void
  /** Column widths by id (overrides `width`), and the resize callback; without it columns do not resize. */
  widths?: Record<string, number>
  onResize?: (col: string, width: number) => void
  selected?: (key: string) => boolean
  /** The keyboard cursor row. */
  cursor?: string | null
  /** Rows dim (finished, stopped). */
  dim?: (row: R) => boolean
  rowClass?: (row: R) => string | undefined
  onRowMouseDown?: (e: MouseEvent, row: R, index: number) => void
  onRowClick?: (e: MouseEvent, row: R, index: number) => void
  onRowDblClick?: (e: MouseEvent, row: R, index: number) => void
  onRowContextMenu?: (e: MouseEvent, row: R, index: number) => void
  onKeyDown?: (e: KeyboardEvent) => void
  /** Shown instead of the rows when there are none (below the header). */
  empty?: JSX.Element
  ref?: (api: VirtualListApi) => void
  class?: string
}

const MIN_COL = 40
/** The smallest a column may get: 40px, or its declared width when that is narrower (a check box column). */
const minOf = (declared: number) => Math.min(MIN_COL, declared)

export function DataTable<R>(props: DataTableProps<R>) {
  const rh = () => props.rowHeight ?? 28
  const widthOf = (c: Column<R>) => Math.max(minOf(c.width), props.widths?.[c.id] ?? c.width)
  const cols = createMemo(() => props.columns.map((c) => (c.grow ? `minmax(${widthOf(c)}px, 1fr)` : `${widthOf(c)}px`)).join(' '))
  const minWidth = createMemo(() => props.columns.reduce((n, c) => n + widthOf(c), 0))

  const startResize = (e: PointerEvent, c: Column<R>) => {
    if (!props.onResize) return
    e.preventDefault()
    e.stopPropagation()
    const startX = e.clientX
    const start = widthOf(c)
    const el = e.currentTarget as HTMLElement
    el.setPointerCapture(e.pointerId)
    const move = (ev: PointerEvent) => props.onResize!(c.id, Math.max(minOf(c.width), Math.min(1200, Math.round(start + ev.clientX - startX))))
    const up = () => {
      el.removeEventListener('pointermove', move)
      el.removeEventListener('pointerup', up)
      el.removeEventListener('pointercancel', up)
    }
    el.addEventListener('pointermove', move)
    el.addEventListener('pointerup', up)
    el.addEventListener('pointercancel', up)
  }

  const header = (
    <div class="ft-head" role="row">
      <For each={props.columns}>
        {(c) => (
          <div
            class="ft-h"
            classList={{ r: c.align === 'right', c: c.align === 'center' }}
            role="columnheader"
            aria-sort={props.sort?.col === c.id ? (props.sort.desc ? 'descending' : 'ascending') : undefined}
          >
            <Show
              when={c.header}
              fallback={
                <button
                  type="button"
                  class="ft-hb"
                  classList={{ plain: !c.sortable || !props.onSort }}
                  title={c.title ?? c.label}
                  tabindex={c.sortable && props.onSort ? 0 : -1}
                  onClick={() => c.sortable && props.onSort?.(c.id)}
                >
                  <span class="ft-hl">{c.label}</span>
                  <Show when={props.sort?.col === c.id}>
                    <span class="so" aria-hidden="true">
                      {props.sort!.desc ? '▼' : '▲'}
                    </span>
                  </Show>
                </button>
              }
            >
              {/* Untracked: what the header reads inside itself must not rebuild it. */}
              {(h) => <div class="ft-hb plain ft-hx">{untrack(h())}</div>}
            </Show>
            <Show when={props.onResize}>
              <span class="ft-rs" aria-hidden="true" onPointerDown={(e) => startResize(e, c)} onClick={(e) => e.stopPropagation()} />
            </Show>
          </div>
        )}
      </For>
    </div>
  )

  const renderRow = (i: number) => {
    // One memo per mounted index: a new rows array re-renders only the rows whose item changed (by identity).
    const item = createMemo(() => props.rows[i])
    const row = () => item()!
    const key = createMemo(() => (item() === undefined ? '' : props.rowKey(item()!)))
    return (
      <Show when={item() !== undefined}>
        <div
          // One class string: `class` and `classList` on one element would let a changing rowClass wipe sel/cur/dim.
          class={[
            'ft-row',
            props.rowClass?.(row()) ?? '',
            props.selected?.(key()) ? 'sel' : '',
            props.cursor === key() ? 'cur' : '',
            props.dim?.(row()) ? 'dim' : '',
          ]
            .filter(Boolean)
            .join(' ')}
          role="row"
          aria-selected={props.selected ? !!props.selected(key()) : undefined}
          data-key={key()}
          onMouseDown={(e) => props.onRowMouseDown?.(e, row(), i)}
          onClick={(e) => props.onRowClick?.(e, row(), i)}
          onDblClick={(e) => props.onRowDblClick?.(e, row(), i)}
          onContextMenu={(e) => props.onRowContextMenu?.(e, row(), i)}
        >
          <For each={props.columns}>
            {(c) => (
              <div
                class={['ft-c', c.class ?? ''].filter(Boolean).join(' ')}
                classList={{ r: c.align === 'right', c: c.align === 'center', m: !!c.muted }}
                role="gridcell"
                title={c.cellTitle?.(row())}
              >
                {c.render(row(), i)}
              </div>
            )}
          </For>
        </div>
      </Show>
    )
  }

  // Resolved once: a JSX `empty` prop is a getter that would build new nodes on every read.
  const empty = children(() => props.empty)

  return (
    <div
      class={['ft dt', props.class ?? ''].filter(Boolean).join(' ')}
      role="grid"
      aria-label={props.label}
      aria-multiselectable={props.multiselectable ? 'true' : undefined}
      aria-rowcount={props.rows.length + 1}
      tabindex="0"
      style={{ '--ft-cols': cols(), '--ft-min': `${minWidth()}px`, '--ft-rh': `${rh()}px` }}
      onKeyDown={(e) => props.onKeyDown?.(e)}
    >
      <VirtualList
        class="ft-body"
        count={props.rows.length}
        rowHeight={rh()}
        stickyTop={28}
        before={header}
        after={
          <Show when={props.rows.length === 0 && empty.toArray().length > 0}>
            <div class="dt-empty">{empty()}</div>
          </Show>
        }
        renderRow={renderRow}
        ref={props.ref}
      />
    </div>
  )
}

/** Next sort after a header click: same column flips direction, a new one starts ascending (or `descFirst`). */
export function nextSort(cur: SortState | undefined, col: string, descFirst = false): SortState {
  return cur?.col === col ? { col, desc: !cur.desc } : { col, desc: descFirst }
}
