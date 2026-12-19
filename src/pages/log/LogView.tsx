import { createEffect, createMemo, createSignal, Match, onCleanup, Switch, type JSX } from 'solid-js'
import { t } from '~/i18n'
import { copyText } from '~/lib/copytext'
import { errorText } from '~/lib/errors'
import { emptySel, pointerAction, reduceSel, type Sel, type SelAction } from '~/lib/selection'
import { persisted } from '~/state/persist'
import { narrow } from '~/state/viewport'
import { Button } from '~/ui/Button'
import { DataTable, type Column } from '~/ui/DataTable'
import { LoadError, Spinner } from '~/ui/Feedback'
import { setFocusHome } from '~/ui/focus'
import { openContextMenu, openSheet, type MenuItem } from '~/ui/Menu'
import { toast } from '~/ui/Toast'
import type { VirtualListApi } from '~/ui/VirtualList'
import { indexOfId, type LogRow } from './buffer'
import type { FeedKind, LogFeed } from './feed'
import { rowLabel } from './filter'
import { logKeymap, shortcutLabel } from './keys'
import { LogStatus } from './LogStatus'
import { LogToolbar } from './LogToolbar'
import { createTail } from './tail'

export interface LogViewProps<R extends LogRow> {
  kind: FeedKind
  feed: LogFeed<R>
  /** The rows shown: the feed's, filtered, oldest first. */
  rows: readonly R[]
  columns: Column<R>[]
  /** Accessible name of the table. */
  label: string
  text: string
  onText: (v: string) => void
  placeholder: string
  /** Some filter (text, levels) is on. */
  filtered: boolean
  onClearFilter: () => void
  /** Filter controls of the view's own (the level chips), placed in the toolbar. */
  filters?: JSX.Element
  /** A row as one copied line, and the short copy (the message, the IP) with its menu label; the short text names the row. */
  line: (r: R) => string
  short: { label: string; text: (r: R) => string }
  emptyText: string
  /** A phone's row sheet: the lines that tell the whole entry. */
  info: (r: R) => string[]
  rowClass?: (r: R) => string | undefined
}

const ROW_H = 28
const PHONE_ROW_H = 44 // two lines: time and type, then the message
const keyOf = (r: LogRow): string => String(r.id)
const validWidths = (w: Record<string, number>): boolean => Object.values(w).every((v) => typeof v === 'number' && v > 0)

/**
 * A log table with everything around it: toolbar, Explorer-style selection, keyboard, row menu, copy, clear view,
 * follow-the-tail and the status bar. The general and blocked-IP views differ only in columns, filters and copy format.
 */
export function LogView<R extends LogRow>(props: LogViewProps<R>) {
  let grid: HTMLElement | null = null
  let table: VirtualListApi | undefined

  const [sel, setSel] = createSignal<Sel>(emptySel)
  const [kbd, setKbd] = createSignal(false)
  const [follow, setFollow] = persisted('log.follow', true)
  const [widths, setWidths] = persisted<Record<string, number>>(`log.${props.kind}.widths`, {}, validWidths)
  const rowH = () => (narrow() ? PHONE_ROW_H : ROW_H)
  const tail = createTail({ rows: () => props.rows, rowHeight: rowH, follow })

  const keys = createMemo(() => props.rows.map(keyOf))
  // Rows trimmed, cleared or filtered away leave the selection; the cursor moves to its nearest survivor.
  let prevKeys: readonly string[] = []
  createEffect(() => {
    const k = keys()
    setSel((s) => (s.selected.size || s.cursor !== null ? reduceSel(s, { t: 'prune', prev: prevKeys }, k) : s))
    prevKeys = k
  })
  const selectedRows = createMemo((): readonly R[] => {
    const s = sel().selected
    return s.size ? props.rows.filter((r) => s.has(keyOf(r))) : []
  })
  const act = (a: SelAction) => setSel((s) => reduceSel(s, a, keys()))

  /** The table is on the page: its scroll box goes to the tail, and the grid takes focus back after menus. */
  const onTable = (api: VirtualListApi) => {
    table = api
    grid = api.el.closest<HTMLElement>('[role="grid"]')
    tail.attach(api.el)
  }
  onCleanup(setFocusHome(() => grid))

  // ---- Commands ----

  const copy = async (rows: readonly R[], format: (r: R) => string) => {
    if (!rows.length) return
    if (await copyText(rows.map(format).join('\n'))) toast.success(t('log.copied', { n: rows.length }))
    else toast.error(t('common.copy_failed'))
  }
  const copySelected = () => void copy(selectedRows(), props.line)
  const copyShort = () => void copy(selectedRows(), props.short.text)

  const clear = () => {
    const undo = props.feed.clear()
    setSel(emptySel)
    toast.info(t('log.cleared'), { label: t('log.undo'), onClick: undo })
  }

  const toggleFollow = () => {
    if (tail.active()) return setFollow(false)
    setFollow(true)
    tail.resume()
  }

  const refresh = () => void props.feed.refresh()

  // ---- Menus ----

  /** A row's name for its menu or sheet: the start of its message, or its IP. */
  const labelOf = (row: R): string => rowLabel(props.short.text(row)) || t('log.menu')

  /** The row menu: it acts on the selection. */
  const menuItems = (): MenuItem[] => {
    const n = selectedRows().length
    return [
      { id: 'copy', label: t('common.copy'), icon: 'copy', shortcut: shortcutLabel('C'), disabled: !n, onSelect: copySelected },
      { id: 'copy_short', label: props.short.label, disabled: !n, onSelect: copyShort },
      { separator: true },
      { id: 'all', label: t('common.select_all'), shortcut: shortcutLabel('A'), disabled: !props.rows.length, onSelect: () => act({ t: 'all' }) },
      { separator: true },
      { id: 'clear', label: t('log.clear'), icon: 'broom', disabled: !props.feed.rows().length, onSelect: clear },
    ]
  }

  /** A phone's row sheet: the whole entry (a row has room for one line of it) and its copy actions. */
  const rowItems = (row: R): MenuItem[] => [
    ...props.info(row).map((label, i): MenuItem => ({ id: `info${i}`, label, info: true })),
    { separator: true },
    { id: 'copy', label: t('common.copy'), icon: 'copy', onSelect: () => void copy([row], props.line) },
    { id: 'copy_short', label: props.short.label, onSelect: () => void copy([row], props.short.text) },
  ]
  const contextItems = (row: R | undefined): MenuItem[] => (narrow() && row ? rowItems(row) : menuItems())

  const reveal = (key: string | null) => {
    if (key === null) return
    const i = indexOfId(props.rows, Number(key))
    if (i >= 0) table?.scrollToIndex(i)
  }

  /** The Menu key: the row menu under the cursor row (or at the table's corner without one). */
  const openKeyboardMenu = (e: KeyboardEvent) => {
    const cur = sel().cursor
    reveal(cur)
    const el = cur === null ? null : grid?.querySelector<HTMLElement>(`.ft-row[data-key="${cur}"]`)
    const r = (el ?? grid)?.getBoundingClientRect()
    if (!r) return
    const row = cur === null ? undefined : props.rows[indexOfId(props.rows, Number(cur))]
    openContextMenu(e, contextItems(row), {
      label: row ? labelOf(row) : t('log.menu'),
      at: el ? { x: r.left + 16, y: r.bottom } : { x: r.left + 8, y: r.top + 8 },
    })
  }

  // ---- Table events ----

  const onRowClick = (e: MouseEvent, row: R) => {
    if (narrow()) {
      act({ t: 'click', name: keyOf(row) })
      return openSheet(rowItems(row), labelOf(row))
    }
    act(pointerAction(e, keyOf(row)))
  }

  const onRowContextMenu = (e: MouseEvent, row: R) => {
    if (!sel().selected.has(keyOf(row))) act({ t: 'click', name: keyOf(row) })
    openContextMenu(e, contextItems(row), { label: labelOf(row) })
  }

  const onKeyDown = (e: KeyboardEvent) => {
    const page = Math.max(1, Math.floor((table?.el.clientHeight ?? 0) / rowH()) - 1)
    const k = logKeymap(e, page)
    if (!k) return
    e.preventDefault()
    setKbd(true)
    if ('action' in k) {
      act(k.action)
      reveal(sel().cursor)
    } else if (k.command === 'copy') copySelected()
    else if (k.command === 'selectAll') act({ t: 'all' })
    else openKeyboardMenu(e)
  }

  // One element for every empty case, so the table does not rebuild it on each check.
  const empty = (
    <div class="lg-empty">
      <Switch fallback={<span>{props.feed.cleared() ? t('log.empty_cleared') : props.emptyText}</span>}>
        <Match when={!props.feed.loaded() && !props.feed.error()}>
          <Spinner />
        </Match>
        <Match when={!props.feed.loaded() && props.feed.error()}>
          {(err) => <LoadError title={t('log.load_failed')} message={errorText(err())} onRetry={refresh} />}
        </Match>
        <Match when={props.filtered && props.feed.rows().length > 0}>
          <span>{t('log.no_match')}</span>
          <Button onClick={() => props.onClearFilter()}>{t('log.clear_filter')}</Button>
        </Match>
      </Switch>
    </div>
  )

  return (
    <section class="lg-view">
      <LogToolbar
        canCopy={selectedRows().length > 0}
        canCopyAll={props.rows.length > 0}
        canClear={props.feed.rows().length > 0}
        following={tail.active()}
        text={props.text}
        placeholder={props.placeholder}
        filters={props.filters}
        onText={props.onText}
        onCopy={copySelected}
        onCopyAll={() => void copy(props.rows, props.line)}
        onClear={clear}
        onFollow={toggleFollow}
        onRefresh={refresh}
      />
      <div class="lg-body" onPointerDown={() => setKbd(false)}>
        <DataTable
          class={['lg-table', kbd() ? 'kbd' : '', sel().cursor !== null ? 'has-cur' : ''].filter(Boolean).join(' ')}
          label={props.label}
          multiselectable
          columns={props.columns}
          rows={props.rows}
          rowKey={keyOf}
          rowHeight={rowH()}
          widths={widths()}
          onResize={(col, w) => setWidths((prev) => ({ ...prev, [col]: w }))}
          selected={(k) => sel().selected.has(k)}
          cursor={sel().cursor}
          rowClass={props.rowClass}
          onRowClick={onRowClick}
          onRowContextMenu={onRowContextMenu}
          onKeyDown={onKeyDown}
          empty={empty}
          ref={onTable}
        />
      </div>
      <LogStatus
        total={props.feed.rows().length}
        shown={props.rows.length}
        filtered={props.filtered}
        selected={selectedRows().length}
        error={props.feed.error()}
      />
    </section>
  )
}
