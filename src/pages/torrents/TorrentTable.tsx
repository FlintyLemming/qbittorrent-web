import { createMemo, createRenderEffect, createSignal, onCleanup, Show, type JSX } from 'solid-js'
import { t } from '~/i18n'
import { pointerAction, selSummary, type Sel, type SelAction } from '~/lib/selection'
import { isStopped } from '~/lib/torrent'
import { DataTable, type Column, type SortState } from '~/ui/DataTable'
import type { VirtualListApi } from '~/ui/VirtualList'
import { PhoneCell, tor } from './cells'
import type { TorrentColumn } from './columns'
import { createTypeahead, findByPrefix, listKeymap } from './keys'
import { createTouchPress } from './touch'

const HEAD_H = 28
const ROW_H = 28
const PHONE_ROW_H = 56
const MODIFIERS = new Set(['Shift', 'Control', 'Meta', 'Alt', 'AltGraph', 'CapsLock'])

export interface TorrentTableApi {
  /** The grid (focus home after menus and dialogs). */
  el: () => HTMLElement | null
  reveal: (hash: string) => void
}

export interface TorrentTableProps {
  /** Hashes in display order (DataTable re-renders a row only when the hash at its index changes). */
  order: readonly string[]
  columns: TorrentColumn[]
  phone: boolean
  sel: Sel
  onSelect: (a: SelAction) => void
  /** Touch multi-select mode: taps toggle rows. */
  selecting: boolean
  onSelectingChange: (v: boolean) => void
  sort: SortState
  onSort: (col: string) => void
  widths: Record<string, number>
  onResize: (col: string, width: number) => void
  /** A header dragged to another place: its new index among the shown columns. */
  onReorder: (col: string, to: number) => void
  /** Double-click / Enter. */
  onOpen: (hash: string) => void
  onDelete: () => void
  /** Ctrl/⌘+C: copy the selected torrents' names. */
  onCopy: () => void
  /** F2 with one torrent selected. */
  onRename: () => void
  /** The selection's menu: at the pointer (right-click), or at `at` under the cursor's row (the keyboard's menu key). */
  onMenu: (e: MouseEvent | KeyboardEvent, at?: { x: number; y: number }) => void
  /** A touch tap outside selection mode: the row's sheet. */
  onRowTap: (hash: string) => void
  empty: JSX.Element
  ref?: (api: TorrentTableApi) => void
}

/**
 * The torrent list: the shared DataTable with a check box column, Explorer-style selection (click, Ctrl/⌘, Shift,
 * keys), right-click menus, header drag to reorder, and on touch screens long-press multi-select.
 */
export function TorrentTable(props: TorrentTableProps) {
  let wrap!: HTMLDivElement
  let vl: VirtualListApi | undefined
  const grid = () => wrap?.querySelector<HTMLElement>('.ft') ?? null
  const [kbd, setKbd] = createSignal(false)
  const rowH = () => (props.phone ? PHONE_ROW_H : ROW_H)
  const isSel = (h: string) => props.sel.selected.has(h)
  const summary = createMemo(() => selSummary(props.sel.selected, props.order))

  // ---- Touch ----
  let pointer = 'mouse'
  const touched = (e: MouseEvent) => {
    const p = (e as PointerEvent).pointerType
    return p ? p === 'touch' : pointer === 'touch'
  }
  const toggleTouch = (h: string) => {
    props.onSelect({ t: 'toggle', name: h })
    props.onSelectingChange(props.sel.selected.size > 0)
  }
  const press = createTouchPress((h) => {
    if (props.selecting && props.sel.selected.size) return toggleTouch(h)
    props.onSelect({ t: 'click', name: h })
    props.onSelectingChange(true)
  })

  // ---- Columns ----
  const toggleAll = (e: MouseEvent) => {
    if (summary().all) {
      props.onSelect({ t: 'clear' })
      props.onSelectingChange(false)
    } else {
      props.onSelect({ t: 'all' })
      if (touched(e)) props.onSelectingChange(true)
    }
  }
  /** The select-all box in the check column's header: checked when every row is, a dash when some are. */
  const SelectAll = () => {
    const label = () => (summary().all ? t('torrents.deselect_all') : t('common.select_all'))
    const box = (
      <input
        type="checkbox"
        class="ck"
        checked={summary().all}
        disabled={!summary().total}
        aria-label={label()}
        onClick={(e) => {
          toggleAll(e)
          // The box shows the selection, not its own toggle.
          e.currentTarget.checked = summary().all
          e.currentTarget.indeterminate = summary().some
        }}
      />
    ) as HTMLInputElement
    createRenderEffect(() => (box.indeterminate = summary().some))
    // The whole header cell is the box's target (a finger's worth). Not a <label>: its click would focus the box, and a
    // mouse press must leave focus on the list, which keeps its keys.
    return (
      <span
        class="tp-all"
        title={label()}
        onMouseDown={(e) => e.preventDefault()}
        onClick={(e) => e.target !== box && !box.disabled && box.click()}
      >
        {box}
      </span>
    )
  }
  const ckColumn = createMemo<Column<string>>(() => ({
    id: '__ck',
    label: t('common.select_all'),
    header: () => <SelectAll />,
    width: props.phone ? 40 : 32,
    class: 'ft-ck tp-ckc',
    render: (h) => (
      <input
        type="checkbox"
        class="ck"
        tabindex="-1"
        aria-hidden="true"
        checked={isSel(h)}
        onClick={(e) => {
          e.stopPropagation()
          if (press.takeClick()) return e.preventDefault()
          if (touched(e)) toggleTouch(h)
          else props.onSelect({ t: 'toggle', name: h })
        }}
      />
    ),
  }))
  const phoneColumn = createMemo<Column<string>>(() => ({
    id: 'name',
    label: t('torrents.col_name'),
    width: 160,
    grow: true,
    sortable: true,
    class: 'tp-phc',
    render: (h) => <PhoneCell hash={h} />,
  }))
  const columns = createMemo<Column<string>[]>(() => [ckColumn(), ...(props.phone ? [phoneColumn()] : props.columns)])

  // ---- Keyboard ----
  const typeahead = createTypeahead()
  const reveal = (h: string | null) => {
    if (h === null) return
    const i = props.order.indexOf(h)
    if (i >= 0) vl?.scrollToIndex(i)
  }
  const pageRows = () => {
    const box = wrap.querySelector<HTMLElement>('.vlist')
    return Math.max(1, Math.floor(((box?.clientHeight ?? 0) - HEAD_H) / rowH()) - 1)
  }
  const menuAtCursor = (e: KeyboardEvent) => {
    const h = props.sel.cursor ?? props.order.find(isSel) ?? null
    if (h === null) return
    if (!isSel(h)) props.onSelect({ t: 'click', name: h })
    reveal(h)
    const row = [...wrap.querySelectorAll<HTMLElement>('.ft-row[data-key]')].find((el) => el.dataset.key === h)
    const r = (row ?? wrap).getBoundingClientRect()
    props.onMenu(e, { x: r.left + Math.min(48, r.width / 2), y: row ? r.bottom : r.top + 8 })
  }
  const onKeyDown = (e: KeyboardEvent) => {
    if (e.target !== grid()) return
    if (!MODIFIERS.has(e.key)) setKbd(true)
    const r = listKeymap(e, pageRows())
    if (!r) return
    if ('action' in r) {
      props.onSelect(r.action)
      if (r.action.t !== 'all' && r.action.t !== 'clear') reveal(props.sel.cursor)
    } else if ('type' in r) {
      const word = typeahead(r.type)
      const names = props.order.map((h) => tor(h)?.name ?? '')
      const cur = props.sel.cursor === null ? -1 : props.order.indexOf(props.sel.cursor)
      // While a word grows the current row may still match; a fresh letter moves past it.
      const i = findByPrefix(names, word, word.length > 1 ? cur - 1 : cur)
      if (i === null) return
      props.onSelect({ t: 'click', name: props.order[i]! })
      reveal(props.order[i]!)
    } else if (r.command === 'selectAll') props.onSelect({ t: 'all' })
    else if (r.command === 'delete') {
      if (!props.sel.selected.size) return
      props.onDelete()
    } else if (r.command === 'copy') {
      // Text selected on the page is the browser's to copy.
      if (!props.sel.selected.size || !!window.getSelection()?.toString()) return
      props.onCopy()
    } else if (r.command === 'rename') {
      if (props.sel.selected.size !== 1) return
      props.onRename()
    } else if (r.command === 'menu') menuAtCursor(e)
    else if (r.command === 'open') {
      const h = props.sel.cursor ?? props.order.find(isSel)
      if (!h) return
      props.onOpen(h)
    }
    e.preventDefault()
  }

  // ---- Header drag: reorder columns ----
  const [dropX, setDropX] = createSignal<number | null>(null)
  let stopDrag: (() => void) | undefined
  onCleanup(() => stopDrag?.())
  const onHeadPointerDown = (e: PointerEvent) => {
    if (props.phone || e.button !== 0 || e.pointerType === 'touch') return
    const target = e.target as Element
    const cell = target.closest<HTMLElement>('.ft-head > .ft-h')
    if (!cell || target.closest('.ft-rs')) return
    const cells = [...cell.parentElement!.children] as HTMLElement[]
    const from = cells.indexOf(cell) - 1 // the check column comes first
    const col = props.columns[from]
    if (!col) return
    const startX = e.clientX
    let dragging = false
    let to = from
    const move = (ev: PointerEvent) => {
      if (!dragging) {
        if (Math.abs(ev.clientX - startX) < 6) return
        dragging = true
        document.body.classList.add('resizing')
      }
      // The gap the pointer is nearest to, among the shown columns (never before the check column).
      const rects = cells.slice(1).map((c) => c.getBoundingClientRect())
      to = rects.findIndex((r) => ev.clientX < r.left + r.width / 2)
      if (to < 0) to = rects.length
      const edge = to < rects.length ? rects[to]!.left : rects[rects.length - 1]!.right
      setDropX(edge - wrap.getBoundingClientRect().left)
    }
    const up = () => {
      stop()
      if (!dragging) return
      // The click that ends the drag must not sort.
      const eat = (ev: MouseEvent) => {
        ev.stopPropagation()
        ev.preventDefault()
      }
      window.addEventListener('click', eat, { capture: true, once: true })
      setTimeout(() => window.removeEventListener('click', eat, { capture: true }), 0)
      const final = to > from ? to - 1 : to
      if (final !== from) props.onReorder(col.id, final)
    }
    function stop() {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', up)
      window.removeEventListener('pointercancel', stop)
      document.body.classList.remove('resizing')
      setDropX(null)
      stopDrag = undefined
    }
    stopDrag?.()
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
    window.addEventListener('pointercancel', stop)
    stopDrag = stop
  }

  props.ref?.({ el: grid, reveal })

  return (
    <div
      ref={wrap}
      class="tp-table"
      classList={{ 'tp-phone': props.phone }}
      onPointerDown={(e) => {
        pointer = e.pointerType || 'mouse'
        if (pointer !== 'touch') {
          press.reset()
          return onHeadPointerDown(e)
        }
        const row = (e.target as Element).closest<HTMLElement>('.ft-row[data-key]')
        if (row && !(e.target as Element).closest('input, button')) press.start(e, row.dataset.key!)
      }}
      onClick={(e) => {
        // A click on the empty space under the rows clears the selection, as in a file manager.
        if (!(e.target as Element).closest('.ft-row, .ft-head, button, a, input')) {
          props.onSelect({ t: 'clear' })
          props.onSelectingChange(false)
        }
      }}
    >
      <DataTable<string>
        class={['tp-dt', kbd() ? 'kbd' : '', props.sel.cursor !== null ? 'has-cur' : '', props.selecting ? 'selecting' : ''].filter(Boolean).join(' ')}
        label={t('torrents.list')}
        multiselectable
        columns={columns()}
        rows={props.order}
        rowKey={(h) => h}
        rowHeight={rowH()}
        sort={props.sort}
        onSort={props.onSort}
        widths={props.widths}
        onResize={props.phone ? undefined : (id, w) => id !== '__ck' && props.onResize(id, w)}
        selected={isSel}
        cursor={props.sel.cursor}
        dim={(h) => {
          const s = tor(h)?.state
          return !!s && isStopped(s)
        }}
        onRowMouseDown={(e) => {
          setKbd(false)
          const target = e.target as Element
          // A row's check box takes no focus of its own: the list keeps it, and with it the arrow keys.
          if (target.closest('.tp-ckc')) e.preventDefault()
          if (!target.closest('button, a')) grid()?.focus({ preventScroll: true })
        }}
        onRowClick={(e, h) => {
          if (press.takeClick()) return
          if (!touched(e)) return props.onSelect(pointerAction(e, h))
          if (props.selecting || (e.target as Element).closest('.tp-ckc')) return toggleTouch(h)
          props.onRowTap(h)
        }}
        onRowDblClick={(e, h) => {
          if (touched(e) || (e.target as Element).closest('.tp-ckc')) return
          props.onOpen(h)
        }}
        onRowContextMenu={(e, h) => {
          e.preventDefault()
          e.stopPropagation()
          if (press.contextMenu(e)) return
          grid()?.focus({ preventScroll: true })
          if (!isSel(h)) props.onSelect({ t: 'click', name: h })
          props.onMenu(e)
        }}
        onKeyDown={onKeyDown}
        empty={props.empty}
        ref={(api) => (vl = api)}
      />
      <Show when={dropX() !== null}>
        <div class="tp-dropline" style={{ left: `${dropX()}px` }} aria-hidden="true" />
      </Show>
    </div>
  )
}
