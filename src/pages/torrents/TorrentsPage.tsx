import { createEffect, createMemo, createSignal, on, onCleanup, onMount, Show } from 'solid-js'
import { t } from '~/i18n'
import { copyText } from '~/lib/copytext'
import { errorText, reportError } from '~/lib/errors'
import { emptySel, reduceSel, selSummary, type Sel, type SelAction } from '~/lib/selection'
import { isErrored, isStopped } from '~/lib/torrent'
import { lastError, sync, syncNow, torrentList } from '~/state/sync'
import { narrow } from '~/state/viewport'
import { Button } from '~/ui/Button'
import { nextSort } from '~/ui/DataTable'
import { Drawer } from '~/ui/Drawer'
import { InfoBar } from '~/ui/Feedback'
import { setFocusHome } from '~/ui/focus'
import { openContextMenu, openMenu, openSheet, type MenuItem } from '~/ui/Menu'
import { Splitter } from '~/ui/Splitter'
import { toast } from '~/ui/Toast'
import { confirmDelete, openAddDialog, startTorrents, stopTorrents, type AddDialogInput } from './actions'
import { tor } from './cells'
import { defaultLayout, reorderShown, toggleColumn, type ColumnId } from './columnLayout'
import { buildColumns, missingColumns } from './columns'
import { openColumnsDialog } from './ColumnsDialog'
import { DetailsPanel } from './details/DetailsPanel'
import { DropPaste } from './DropPaste'
import { EmptyState, type EmptyKind } from './EmptyState'
import { createTorrentData } from './data'
import { DEFAULT_FILTERS, hashesFor, isFiltered, unusedOf, type Filters } from './filters'
import { columnMenu, renameEntry, rowSheet, selectionMenu, sortMenu } from './menus'
import { PhoneDetails } from './PhoneDetails'
import {
  columnLayout,
  DETAILS_MIN,
  detailsHeight,
  detailsOpen,
  filters,
  folded,
  resizeColumn,
  setColumnLayout,
  setDetailsHeight,
  setDetailsOpen,
  setFilters,
  setSideWidth,
  setSort,
  SIDE_MAX,
  SIDE_MIN,
  sideWidth,
  sort,
  toggleFolded,
} from './prefs'
import { detailsTarget, pruneSel, selectedInOrder } from './sel'
import { Sidebar } from './Sidebar'
import { sideMenu, type SideEntry } from './sideMenu'
import { SelectBar, StatusBar } from './StatusBar'
import { sameOrder } from './sorting'
import { Toolbar } from './Toolbar'
import { TorrentTable, type TorrentTableApi } from './TorrentTable'

/** The table keeps at least this much height when the details split grows. */
const TABLE_MIN = 120

/** Runs an action of the actions part; it reports its own failures, this catches what slips through. */
function run(p: Promise<unknown>): void {
  p.catch(reportError)
}

/**
 * The main page (#/): filter sidebar | toolbar, torrent table, optional details split, status bar. Phones get the
 * sidebar in a drawer, two-line rows, long-press multi-select and full-screen details.
 */
export default function TorrentsPage() {
  const phone = narrow
  let table: TorrentTableApi | undefined
  let fileInput!: HTMLInputElement
  onCleanup(setFocusHome(() => table?.el()))

  const data = createTorrentData()
  const order = data.order

  // ---- Filters (the sidebar, a drawer on phones) ----
  const [drawer, setDrawer] = createSignal(false)
  createEffect(on(phone, (p) => !p && setDrawer(false), { defer: true }))
  const setFilter = (patch: Partial<Filters>) => {
    setFilters({ ...filters(), ...patch })
    if (phone()) setDrawer(false)
  }
  const clearFilters = () => setFilters({ ...DEFAULT_FILTERS })

  // ---- Selection ----
  const [sel, setSel] = createSignal<Sel>(emptySel)
  const [selecting, setSelecting] = createSignal(false)
  const onSelect = (a: SelAction) => setSel((s) => reduceSel(s, a, order()))
  let prevOrder: readonly string[] = []
  createEffect(
    on(order, (o) => {
      setSel((s) => pruneSel(s, o, prevOrder))
      prevOrder = o
    }),
  )
  createEffect(() => {
    if (sel().selected.size === 0) setSelecting(false)
  })
  const selected = createMemo(() => selectedInOrder(sel(), order()))
  const canStart = createMemo(() => selected().some((h) => { const s = tor(h)?.state; return !!s && (isStopped(s) || isErrored(s)) }))
  const canStop = createMemo(() => selected().some((h) => { const s = tor(h)?.state; return !!s && !isStopped(s) }))
  const selectedSize = createMemo(() => selected().reduce((n, h) => n + Math.max(0, tor(h)?.size ?? 0), 0))

  // ---- Columns ----
  // A coarse clock for "last activity … ago": it moves with the refreshes.
  const now = createMemo(() => {
    void sync.rid
    return Math.floor(Date.now() / 1000)
  })
  const allColumns = createMemo(() => buildColumns(now))
  // Columns of fields an older server does not send are not offered (any torrent tells: they all carry the same fields).
  // The memo reads a live field (popularity) of the first torrent: it compares, so a refresh changes nothing downstream.
  const missing = createMemo(() => missingColumns(torrentList()[0]), [], { equals: sameOrder })
  const available = (id: ColumnId) => !missing().includes(id)
  const shownColumns = createMemo(() => {
    const all = allColumns()
    return columnLayout()
      .visible.filter((id): id is ColumnId => id in all && available(id as ColumnId))
      .map((id) => all[id])
  })
  const onSort = (col: string) => {
    const c = allColumns()[col as ColumnId]
    setSort(nextSort(sort(), col, !!c?.descFirst))
  }
  const openColumns = (e: MouseEvent) => {
    const trigger = e.currentTarget as HTMLElement
    // The menu opens again after each tick, so several columns can be switched in one go.
    const show = (keyboard: boolean) =>
      openMenu(
        trigger.getBoundingClientRect(),
        columnMenu({
          columns: allColumns(),
          visible: columnLayout().visible,
          available,
          onToggle: (id) => {
            setColumnLayout(toggleColumn(columnLayout(), id))
            queueMicrotask(() => show(false))
          },
          onOrder: () => run(openColumnsDialog(allColumns, available)),
          onReset: () => setColumnLayout(defaultLayout()),
        }),
        { trigger, keyboard },
      )
    show(e.detail === 0)
  }

  // ---- Details ----
  const [phoneDetails, setPhoneDetails] = createSignal<string | null>(null)
  const onScreen = createMemo(() => new Set(order()))
  /**
   * The torrent the details split shows: the selected cursor row. Without one (the selection was cleared, the cursor
   * moved on its own) the last one shown stays while it is on screen; when it was deleted or filtered away the cursor's
   * new row (the nearest survivor, as qBittorrent's properties follow its current row) takes over, and the last one
   * stays, filtered out, when nothing on screen can.
   */
  const detailsHash = createMemo<string | null>((last) => detailsTarget(sel(), onScreen(), last, (h) => !!tor(h)), null)
  const openDetails = (h: string) => {
    if (phone()) return setPhoneDetails(h)
    if (sel().cursor !== h || !sel().selected.has(h)) onSelect({ t: 'click', name: h })
    setDetailsOpen(true)
  }
  // The torrent shown full-screen went away (deleted elsewhere), or the window widened past the phone layout: close it.
  createEffect(() => {
    const h = phoneDetails()
    if (h && ((sync.ready && !tor(h)) || !phone())) setPhoneDetails(null)
  })
  let body!: HTMLDivElement
  const [bodyH, setBodyH] = createSignal(0)
  onMount(() => {
    if (typeof ResizeObserver === 'undefined') return
    const ro = new ResizeObserver(() => setBodyH(body.clientHeight))
    ro.observe(body)
    onCleanup(() => ro.disconnect())
  })
  // Unmeasured (no ResizeObserver), the stored height stands and CSS keeps the split inside the page.
  const detailsMax = () => (bodyH() ? Math.max(DETAILS_MIN, bodyH() - TABLE_MIN) : 4000)
  const detailsH = () => (bodyH() ? Math.min(detailsHeight(), detailsMax()) : detailsHeight())

  // ---- Actions ----
  const add = (input?: AddDialogInput) => run(openAddDialog(input))
  const pickFiles = () => {
    fileInput.value = ''
    fileInput.click()
  }
  const addItems = (): MenuItem[] => [
    { id: 'links', label: t('torrents.add_links'), icon: 'magnet', onSelect: () => add({ urls: '' }) },
    { id: 'files', label: t('torrents.add_files'), icon: 'file', onSelect: pickFiles },
  ]
  const deleteSelected = () => {
    if (selected().length) run(confirmDelete(selected()))
  }
  /** The menu's title for screen readers (a sheet's): the torrent's name, or how many are selected. */
  const selectionLabel = (hashes: string[]) =>
    hashes.length === 1 ? (tor(hashes[0]!)?.name ?? '') : t('torrents.selected_n', { n: hashes.length })
  const onTableMenu = (e: MouseEvent | KeyboardEvent, at?: { x: number; y: number }) => {
    const hashes = selected()
    openContextMenu(e, selectionMenu(hashes), { label: selectionLabel(hashes), at })
  }
  /** Ctrl/⌘+C in the list: the selected torrents' names, one per line. */
  const copyNames = async () => {
    const names = selected().flatMap((h) => tor(h)?.name ?? [])
    if (!names.length) return
    if (await copyText(names.join('\n'))) toast.success(t('common.copied'))
    else toast.error(t('common.copy_failed'))
  }
  /** F2: the actions part's rename (when it offers one for the selection). */
  const renameSelected = () => renameEntry(selected())?.()
  // A tap on a row (not a context menu: it says what the row is and offers its details first) is always a sheet.
  const onRowTap = (h: string) => {
    const name = tor(h)?.name ?? ''
    openSheet(rowSheet(h, name, () => setPhoneDetails(h)), name)
  }
  // The selection bar's 更多 (phones only): a menu button, so the sheet keeps it as its trigger.
  const openSelectionSheet = (e: MouseEvent) => {
    const hashes = selected()
    const items = selectionMenu(hashes)
    if (items.length) openSheet(items, selectionLabel(hashes), e.currentTarget as HTMLElement)
  }

  // ---- Sidebar menus ----
  const entryFilter = (entry: SideEntry): Partial<Filters> =>
    entry.kind === 'status' ? { status: (entry.value ?? 'all') as Filters['status'] } : { [entry.kind]: entry.value }
  const onSideMenu = (entry: SideEntry, e: MouseEvent | KeyboardEvent, at?: { x: number; y: number }) => {
    const items = sideMenu(entry, {
      hashes: () => hashesFor(data.rawList(), entryFilter(entry), data.ctx()),
      categories: data.categoryNames(),
      subcategories: data.subcategories(),
      unusedCategories: () => unusedOf(data.categoryNames(), data.counts().categories),
      unusedTags: () => unusedOf(sync.tags, data.counts().tags),
    })
    openContextMenu(e, items, { label: entry.label, at })
  }
  const sidebar = () => (
    <Sidebar
      counts={data.counts()}
      filters={filters()}
      categories={data.categories()}
      tags={data.tags()}
      trackers={data.trackerHosts()}
      trackerStatuses={data.trackerStatuses()}
      folded={folded()}
      onToggleFold={toggleFolded}
      onFilter={setFilter}
      onMenu={onSideMenu}
    />
  )

  // ---- Page keys ----
  // Ctrl/⌘+A with nothing in particular focused (after a click on blank space) selects every row, as in the list.
  onMount(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || !(e.ctrlKey || e.metaKey) || e.altKey || e.shiftKey || e.key.toLowerCase() !== 'a') return
      const a = document.activeElement
      if (a && a !== document.body) return
      if (document.querySelector('.scrim, .sheet-scrim, .drawer-scrim, .menu, .tp-full')) return
      e.preventDefault()
      onSelect({ t: 'all' })
    }
    window.addEventListener('keydown', onKey)
    onCleanup(() => window.removeEventListener('keydown', onKey))
  })

  const emptyKind = (): EmptyKind => (!sync.ready ? 'loading' : torrentList().length === 0 ? 'none' : 'nomatch')
  const empty = <EmptyState kind={emptyKind()} onAdd={() => add()} onClearFilters={clearFilters} />

  return (
    <div class="tp">
      <Show when={!phone()}>
        <aside class="side tp-side" style={{ width: `${sideWidth()}px` }}>
          {sidebar()}
        </aside>
        <Splitter dir="x" value={sideWidth()} min={SIDE_MIN} max={SIDE_MAX} onChange={setSideWidth} label={t('torrents.side_resize')} />
      </Show>
      <section class="tp-main">
        <Toolbar
          phone={phone()}
          selected={selected().length}
          canStart={canStart()}
          canStop={canStop()}
          search={filters().text}
          onSearch={(text) => setFilters({ ...filters(), text })}
          onSearchDown={() => {
            table?.el()?.focus()
            if (sel().cursor === null) onSelect({ t: 'home' })
          }}
          onAdd={() => add()}
          addItems={addItems}
          onStart={() => run(startTorrents(selected()))}
          onStop={() => run(stopTorrents(selected()))}
          onDelete={deleteSelected}
          moreItems={() => selectionMenu(selected())}
          onColumns={openColumns}
          detailsOpen={detailsOpen()}
          onToggleDetails={() => setDetailsOpen(!detailsOpen())}
          onFilters={() => setDrawer(true)}
          filtered={isFiltered({ ...filters(), text: '' })}
          sortItems={() => sortMenu({ columns: allColumns(), sort: sort(), onSort: setSort })}
        />
        <Show when={lastError()}>
          {(err) => (
            <InfoBar role="status" actions={<Button onClick={() => void syncNow()}>{t('torrents.retry_now')}</Button>}>
              {err().status === 0 ? t('common.offline_retrying') : t('torrents.refresh_failed', { msg: errorText(err()) })}
            </InfoBar>
          )}
        </Show>
        <div class="tp-body" ref={body}>
          <TorrentTable
            order={order()}
            columns={shownColumns()}
            phone={phone()}
            sel={sel()}
            onSelect={onSelect}
            selecting={selecting()}
            onSelectingChange={setSelecting}
            sort={sort()}
            onSort={onSort}
            widths={columnLayout().widths}
            onResize={resizeColumn}
            onReorder={(id, to) => setColumnLayout(reorderShown(columnLayout(), shownColumns().map((c) => c.id), id, to))}
            onOpen={openDetails}
            onDelete={deleteSelected}
            onCopy={() => void copyNames()}
            onRename={renameSelected}
            onMenu={onTableMenu}
            onRowTap={onRowTap}
            empty={empty}
            ref={(api) => (table = api)}
          />
          <Show when={!phone() && detailsOpen()}>
            <Splitter
              dir="y"
              invert
              value={detailsH()}
              min={DETAILS_MIN}
              max={detailsMax()}
              onChange={setDetailsHeight}
              label={t('torrents.details_resize')}
            />
            <div class="tp-details" style={{ height: `${detailsH()}px` }}>
              <Show when={detailsHash()} fallback={<div class="tp-details-pick">{t('torrents.details_pick')}</div>}>
                {(h) => <DetailsPanel hash={h()} onClose={() => setDetailsOpen(false)} />}
              </Show>
            </div>
          </Show>
        </div>
        <Show
          when={phone() && selecting() && sel().selected.size > 0}
          fallback={<StatusBar shown={order().length} total={torrentList().length} selected={selected().length} selectedSize={selectedSize()} />}
        >
          <SelectBar
            count={sel().selected.size}
            all={selSummary(sel().selected, order()).all}
            onAll={() => onSelect({ t: selSummary(sel().selected, order()).all ? 'clear' : 'all' })}
            onMore={openSelectionSheet}
            onClose={() => onSelect({ t: 'clear' })}
          />
        </Show>
      </section>

      <Show when={phone() && drawer()}>
        <Drawer label={t('torrents.filters')} onClose={() => setDrawer(false)}>
          {sidebar()}
        </Drawer>
      </Show>
      <Show when={phone() && phoneDetails()}>{(h) => <PhoneDetails hash={h()} onClose={() => setPhoneDetails(null)} />}</Show>
      <DropPaste onFiles={(files) => add({ files })} onLinks={(urls) => add({ urls })} />
      <input
        ref={fileInput}
        type="file"
        class="tp-file"
        accept=".torrent,application/x-bittorrent"
        multiple
        tabindex="-1"
        aria-hidden="true"
        onChange={(e) => {
          const files = [...(e.currentTarget.files ?? [])]
          if (files.length) add({ files })
        }}
      />
    </div>
  )
}
