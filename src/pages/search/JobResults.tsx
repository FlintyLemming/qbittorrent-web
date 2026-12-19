import { createMemo, Match, Show, Switch } from 'solid-js'
import type { SearchResult } from '~/api/types'
import { t } from '~/i18n'
import { copyText } from '~/lib/copytext'
import { formatDate, formatSize } from '~/lib/format'
import { openAddDialog } from '~/pages/torrents/actions'
import { narrow } from '~/state/viewport'
import { Button, IconButton } from '~/ui/Button'
import { DataTable, nextSort, type Column } from '~/ui/DataTable'
import { Counted, Spinner } from '~/ui/Feedback'
import { openContextMenu, type MenuItem } from '~/ui/Menu'
import { toast } from '~/ui/Toast'
import { modShortcut } from './grid'
import type { Job } from './jobs'
import { PANEL_ID, tabId } from './JobTabs'
import { jobStatusText } from './labels'
import { displayName } from './options'
import { plugins } from './plugins'
import { clearFilters, FilterRow, ResultsBar } from './ResultsBar'
import {
  DESC_FIRST,
  downloadUrls,
  engineLabel,
  formatCount,
  rangeActive,
  resultMatcher,
  safeLink,
  sortRows,
  type ResultRow,
} from './results'
import { filtersOpen, filterText, range, resultSort, resultWidths, setResultSort, setResultWidths } from './ui'
import { createGrid, type MenuAt } from './useGrid'

const ROW_H = 28
const NARROW_ROW_H = 48

type CopyWhat = 'name' | 'link' | 'descr'
const pick = (r: SearchResult, what: CopyWhat): string => (what === 'name' ? r.fileName : what === 'link' ? r.fileUrl : r.descrLink)

/** The name, linked to the result's description page when that is an http(s) link (opened in a new tab). */
function NameCell(props: { r: SearchResult }) {
  const href = () => safeLink(props.r.descrLink)
  return (
    <Show when={href()} fallback={<span class="sr-name">{props.r.fileName}</span>}>
      {(h) => (
        <a
          class="sr-name"
          href={h()}
          target="_blank"
          rel="noopener noreferrer"
          tabindex="-1"
          draggable={false}
          // The table keeps the focus (its keys), and the click opens the page without changing the selection.
          onMouseDown={(e) => e.preventDefault()}
          onClick={(e) => e.stopPropagation()}
          onDblClick={(e) => e.stopPropagation()}
        >
          {props.r.fileName}
        </a>
      )}
    </Show>
  )
}

/** The open tab's results: toolbar, filters, the table and a status bar. */
export function JobResults(props: { job: Job }) {
  const fullNames = createMemo(() => new Map(plugins().map((p) => [p.name, displayName(p)])))
  const engineOf = (r: SearchResult) => engineLabel(r, fullNames())
  const filtering = () => !!filterText().trim() || rangeActive(range())
  const shown = createMemo(() => {
    const rows = props.job.rows()
    const match = resultMatcher(filterText(), range())
    return sortRows(filtering() ? rows.filter((x) => match(x.r)) : rows, resultSort(), engineOf)
  })
  const order = createMemo(() => shown().map((x) => x.key))
  // A key is the result's arrival index in its job.
  const rowOf = (key: string): ResultRow | undefined => props.job.rows()[Number(key)]
  const rowH = () => (narrow() ? NARROW_ROW_H : ROW_H)

  const grid = createGrid({ order, rowHeight: rowH, openMenu: (e, at) => showMenu(e, at) })
  const rowsOf = (keys: string[]) => keys.map(rowOf).filter((x): x is ResultRow => !!x)
  /** Keys and menus act on the selection, else on the keyboard's cursor row; the toolbar only on what is selected. */
  const targets = () => rowsOf(grid.targetKeys())
  const selected = () => rowsOf(grid.selectedKeys())

  const download = (rows: ResultRow[]) => {
    const urls = downloadUrls(rows)
    if (urls.length) void openAddDialog({ urls: urls.join('\n') })
  }
  const openDescr = (rows: ResultRow[]) => {
    for (const x of rows) {
      const url = safeLink(x.r.descrLink)
      if (url) window.open(url, '_blank', 'noopener,noreferrer')
    }
  }
  const copy = async (rows: ResultRow[], what: CopyWhat) => {
    const text = rows
      .map((x) => pick(x.r, what))
      .filter(Boolean)
      .join('\n')
    if (!text) return
    if (await copyText(text)) toast.success(t('common.copied'))
    else toast.error(t('common.copy_failed'))
  }

  const copyItems = (rows: ResultRow[]): MenuItem[] => [
    { id: 'copy-name', label: t('search.copy_name'), icon: 'copy', disabled: !rows.length, onSelect: () => void copy(rows, 'name') },
    {
      id: 'copy-link',
      label: t('search.copy_link'),
      icon: 'magnet',
      shortcut: modShortcut('C'),
      disabled: !rows.some((x) => x.r.fileUrl),
      onSelect: () => void copy(rows, 'link'),
    },
    { id: 'copy-descr', label: t('search.copy_descr'), icon: 'link', disabled: !rows.some((x) => x.r.descrLink), onSelect: () => void copy(rows, 'descr') },
  ]
  const menuItems = (rows: ResultRow[]): MenuItem[] => [
    { id: 'download', label: t('search.download'), icon: 'download', shortcut: 'Enter', disabled: !downloadUrls(rows).length, onSelect: () => download(rows) },
    { id: 'descr', label: t('search.open_descr'), icon: 'external', disabled: !rows.some((x) => safeLink(x.r.descrLink)), onSelect: () => openDescr(rows) },
    { separator: true },
    ...copyItems(rows),
  ]
  function showMenu(e: MouseEvent | KeyboardEvent, at?: MenuAt) {
    const rows = targets()
    if (!rows.length) return
    const label = rows.length === 1 ? rows[0]!.r.fileName : t('search.selected', { n: rows.length })
    openContextMenu(e, menuItems(rows), { label, at })
  }

  const moreKeys = (e: KeyboardEvent) => {
    const mod = e.ctrlKey || e.metaKey
    if (e.key === 'Enter' && !mod && !e.altKey && !e.shiftKey) {
      download(targets())
      return true
    }
    if (mod && !e.altKey && !e.shiftKey && (e.key === 'c' || e.key === 'C')) {
      void copy(targets(), 'link')
      return true
    }
    return false
  }

  const columns = createMemo((): Column<ResultRow>[] => {
    const name: Column<ResultRow> = {
      id: 'name',
      label: t('search.col_name'),
      width: 260,
      grow: true,
      sortable: true,
      class: 'ft-nm sr-nm',
      cellTitle: (x) => x.r.fileName,
      render: (x) => <NameCell r={x.r} />,
    }
    const seeds: Column<ResultRow> = {
      id: 'seeds',
      label: t('search.col_seeds'),
      width: 76,
      align: 'right',
      muted: true,
      sortable: true,
      render: (x) => formatCount(x.r.nbSeeders),
    }
    if (narrow()) {
      return [
        {
          ...name,
          width: 120,
          cellTitle: undefined,
          render: (x) => (
            <div class="sr-two">
              <span class="sr-t1">{x.r.fileName}</span>
              <span class="sr-t2">
                {[formatSize(x.r.fileSize), engineOf(x.r), x.r.pubDate && x.r.pubDate > 0 ? formatDate(x.r.pubDate) : ''].filter(Boolean).join(' · ')}
              </span>
            </div>
          ),
        },
        {
          ...seeds,
          width: 72, // room for its header and the sort mark ("做种数 ▼", "Seeders ▼")
          render: (x) => (
            <div class="sr-two r">
              <span class="sr-t1">{formatCount(x.r.nbSeeders)}</span>
              <span class="sr-t2">{formatCount(x.r.nbLeechers)}</span>
            </div>
          ),
        },
        {
          id: 'more',
          label: '',
          title: t('common.more'),
          width: 44,
          align: 'center',
          class: 'sr-more',
          render: (x) => (
            <IconButton
              icon="more"
              variant="ghost"
              tabindex="-1"
              label={t('common.more')}
              aria-label={t('search.more_of', { name: x.r.fileName })}
              onClick={(e) => {
                e.stopPropagation()
                if (!grid.sel().selected.has(x.key)) grid.apply({ t: 'click', name: x.key })
                showMenu(e)
              }}
            />
          ),
        },
      ]
    }
    const cols: Column<ResultRow>[] = [
      name,
      { id: 'size', label: t('search.col_size'), width: 96, align: 'right', muted: true, sortable: true, render: (x) => formatSize(x.r.fileSize) },
      seeds,
      { id: 'leechers', label: t('search.col_leechers'), width: 76, align: 'right', muted: true, sortable: true, render: (x) => formatCount(x.r.nbLeechers) },
      { id: 'engine', label: t('search.col_engine'), width: 140, sortable: true, cellTitle: (x) => x.r.siteUrl || undefined, render: (x) => engineOf(x.r) },
    ]
    if (props.job.hasPubDate())
      cols.push({ id: 'pub', label: t('search.col_pub'), width: 140, muted: true, sortable: true, render: (x) => formatDate(x.r.pubDate ?? 0) })
    return cols
  })

  const busy = () => props.job.status() === 'running' || props.job.status() === 'stopping'
  const total = () => props.job.rows().length

  const empty = () => (
    <Switch fallback={<span>{t('search.no_results')}</span>}>
      <Match when={total() > 0}>
        <div class="sr-empty-row">
          <span>{t('search.no_match')}</span>
          <Button onClick={clearFilters}>{t('search.clear_filters')}</Button>
        </div>
      </Match>
      <Match when={busy()}>
        <div class="sr-empty-row">
          <Spinner delay={0} />
          <span>{t('search.waiting')}</span>
        </div>
      </Match>
      <Match when={props.job.status() === 'failed' || props.job.status() === 'gone'}>
        <span>{jobStatusText(props.job)}</span>
      </Match>
    </Switch>
  )

  return (
    <div class="sr-res" id={PANEL_ID} role="tabpanel" aria-labelledby={tabId(props.job.id)}>
      <ResultsBar
        count={grid.selectedKeys().length}
        canDownload={downloadUrls(selected()).length > 0}
        canOpen={selected().some((x) => !!safeLink(x.r.descrLink))}
        onDownload={() => download(selected())}
        onOpen={() => openDescr(selected())}
        copyItems={() => copyItems(selected())}
        menuItems={() => menuItems(selected())}
      />
      <Show when={filtersOpen()}>
        <FilterRow />
      </Show>
      <div class="sr-table" ref={grid.setWrap}>
        <DataTable
          class={grid.gridClass('sr-grid')}
          label={t('search.results')}
          multiselectable
          columns={columns()}
          rows={shown()}
          rowKey={(x) => x.key}
          rowHeight={rowH()}
          sort={resultSort()}
          onSort={(col) => setResultSort(nextSort(resultSort(), col, DESC_FIRST.has(col)))}
          widths={resultWidths()}
          onResize={(col, w) => setResultWidths({ ...resultWidths(), [col]: w })}
          selected={(k) => grid.sel().selected.has(k)}
          cursor={grid.sel().cursor}
          onRowMouseDown={(e) => grid.onRowMouseDown(e)}
          onRowClick={(e, x) => grid.onRowClick(e, x.key)}
          onRowDblClick={(e, x) => {
            if ((e.target as Element).closest('a, button')) return
            download([x])
          }}
          onRowContextMenu={(e, x) => grid.onRowContextMenu(e, x.key)}
          onKeyDown={(e) => grid.onKeyDown(e, moreKeys)}
          ref={grid.setList}
          empty={empty()}
        />
      </div>
      <div class="stat sr-stat">
        <Show when={filtering()} fallback={<Counted k="search.count" values={{ n: total() }} />}>
          <Counted k="search.count_filtered" values={{ n: shown().length, total: total() }} />
        </Show>
        <Show when={grid.selectedKeys().length > 0}>
          <Counted k="search.selected" values={{ n: grid.selectedKeys().length }} />
        </Show>
        <span class="stat-sp" />
        <span class="sr-st" classList={{ bad: props.job.status() === 'failed', warn: props.job.offline() }}>
          <Show when={busy()}>
            <span class="spinner sr-spin" aria-hidden="true" />
          </Show>
          <span class="sr-st-t">{jobStatusText(props.job)}</span>
        </span>
      </div>
    </div>
  )
}
