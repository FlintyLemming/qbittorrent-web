import { Show, type JSX } from 'solid-js'
import { t } from '~/i18n'
import { narrow } from '~/state/viewport'
import { Button } from '~/ui/Button'
import { DataTable, type Column, type SortState } from '~/ui/DataTable'
import { InfoBar } from '~/ui/Feedback'
import { openContextMenu, type MenuItem } from '~/ui/Menu'
import { rowEl } from './layout'
import { inControl, isMenuKey, type TableSel } from './tablesel'

/** A touch screen (it does not change while the page is open). */
const coarse: boolean = globalThis.matchMedia?.('(pointer: coarse)').matches ?? false

/** Row height: two-line rows on a phone, finger-sized ones on other touch screens, the app's 28px elsewhere. */
export const rowHeight = (): number => (narrow() ? 48 : coarse ? 36 : 28)

/**
 * One details table: the shared DataTable over row keys (the cells read their live values from a keyed store, so a poll
 * redraws only what changed), with selection, the row menu (right click, long press, Menu key, Shift+F10; through
 * openContextMenu) and a load error above.
 */
export function TableView(props: {
  label: string
  columns: Column<string>[]
  rows: readonly string[]
  sel: TableSel
  sort?: SortState
  onSort?: (col: string) => void
  widths?: Record<string, number>
  onResize?: (col: string, w: number) => void
  error: string | null
  onRetry: () => void
  empty: JSX.Element
  /** The row menu's items, built for the selection as it is when the menu opens. */
  menu?: () => MenuItem[]
  /** Names the menu (a phone's sheet) for screen readers. */
  menuLabel?: string
  /** Keys of the tab's own, before the selection keys (a tree's ← →); true when handled. */
  onKeyDown?: (e: KeyboardEvent) => boolean
  onActivate?: (key: string) => void
  dim?: (key: string) => boolean
  class?: string
}) {
  let box!: HTMLDivElement

  const handle = (e: KeyboardEvent): boolean => {
    if (props.onKeyDown?.(e)) return true
    // Nothing to clear: Escape goes on to whatever holds the panel (the phone's drawer closes).
    if (e.key === 'Escape' && !props.sel.keys().length) return false
    if (props.sel.onKeyDown(e)) return true
    if (isMenuKey(e) && props.menu) {
      e.preventDefault()
      const cur = props.sel.cursor()
      if (cur !== null && !props.sel.selected(cur)) props.sel.dispatch({ t: 'click', name: cur })
      // Below the cursor's row, else at the top of the table.
      const row = rowEl(box, props.sel.cursor())
      const r = (row ?? box).getBoundingClientRect()
      openContextMenu(e, props.menu(), { label: props.menuLabel, at: { x: r.left + 24, y: row ? r.bottom : r.top + 28 } })
      return true
    }
    return false
  }
  // Keys used here stop here: the torrents page's own (Delete, Ctrl+A…) must not act on the torrents as well.
  const onKeyDown = (e: KeyboardEvent) => {
    if (!e.isComposing && handle(e)) e.stopPropagation()
  }

  return (
    <div
      class={['td-table', props.class ?? ''].filter(Boolean).join(' ')}
      ref={box}
      // Rows open their own menu; elsewhere in the table (header, empty space, the Menu key) the browser's would show.
      onContextMenu={(e) => {
        if (!(e.target as Element).closest('.ft-row')) e.preventDefault()
      }}
    >
      <Show when={props.error}>
        {(msg) => (
          <InfoBar role="alert" actions={<Button onClick={() => props.onRetry()}>{t('common.retry')}</Button>}>
            {t('details.load_failed', { msg: msg() })}
          </InfoBar>
        )}
      </Show>
      <DataTable
        label={props.label}
        multiselectable
        columns={props.columns}
        rows={props.rows}
        rowKey={(k) => k}
        rowHeight={rowHeight()}
        sort={props.sort}
        onSort={props.onSort}
        widths={narrow() ? undefined : props.widths}
        onResize={narrow() ? undefined : props.onResize}
        selected={props.sel.selected}
        cursor={props.sel.cursor()}
        dim={props.dim}
        class={props.sel.kbd() ? 'kbd' : undefined}
        onRowMouseDown={(e, k) => props.sel.onRowMouseDown(e, k)}
        onRowContextMenu={(e, k) => {
          if (!props.menu) return
          e.preventDefault()
          props.sel.onRowContextMenu(e, k)
          openContextMenu(e, props.menu(), { label: props.menuLabel })
        }}
        onRowDblClick={(e, k) => {
          if (!inControl(e)) props.onActivate?.(k)
        }}
        onKeyDown={onKeyDown}
        // After a failed load the bar above says why; "no trackers" under it would claim what nobody knows.
        empty={props.error ? undefined : props.empty}
        ref={props.sel.ref}
      />
    </div>
  )
}
