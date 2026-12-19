import { createMemo, Show, type JSX } from 'solid-js'
import { t } from '~/i18n'
import { formatDate } from '~/lib/format'
import { DataTable, type Column, type SortState } from '~/ui/DataTable'
import type { VirtualListApi } from '~/ui/VirtualList'
import { SEP, type ArticleRow } from './model'

/** "2026-12-07 18:14", or the feed's own text when it is not a date we can read. */
export const articleDate = (r: ArticleRow): string => (Number.isNaN(r.time) ? (r.article.date ?? '') : formatDate(r.time / 1000))

export interface ArticleListProps {
  rows: readonly ArticleRow[]
  /** The view spans several feeds (未读, a folder): show which feed each article is from. */
  multi: boolean
  /** One two-line column (phones). */
  compact: boolean
  selectedKey: string | null
  onOpen: (row: ArticleRow) => void
  onDownload: (row: ArticleRow) => void
  onMenu: (e: MouseEvent | KeyboardEvent, row: ArticleRow, at?: { x: number; y: number }) => void
  sort: SortState
  onSort: (col: string) => void
  widths: Record<string, number>
  onResize: (col: string, width: number) => void
  empty: JSX.Element
}

/**
 * The articles of the selected node (DataTable): unread ones bold with a dot. Click or ↑/↓ open one in the reader,
 * double click or Enter download it (qBittorrent's own double click), the menu key or Shift+F10 open its menu.
 */
export function ArticleList(props: ArticleListProps) {
  let api: VirtualListApi | undefined
  let grid: HTMLElement | undefined

  // Unread rows carry .rs-new (rowClass): the dot and the bold title.
  const title = (r: ArticleRow) => (
    <span class="rs-at">
      <span class="rs-dot" aria-hidden="true" />
      <Show when={!r.article.isRead}>
        <span class="rs-sr">{t('rss.unread')}</span>
      </Show>
      <span class="rs-at-t">{r.article.title || t('rss.untitled')}</span>
    </span>
  )

  const columns = createMemo<Column<ArticleRow>[]>(() => {
    if (props.compact) {
      return [
        {
          id: 'title',
          label: t('rss.col_title'),
          width: 120,
          grow: true,
          render: (r) => (
            <div class="rs-m">
              {title(r)}
              <span class="rs-m-s">
                <Show when={props.multi}>{r.feedName} · </Show>
                {articleDate(r)}
              </span>
            </div>
          ),
        },
      ]
    }
    const cols: Column<ArticleRow>[] = [
      {
        id: 'title',
        label: t('rss.col_title'),
        width: 150,
        grow: true,
        sortable: true,
        render: title,
        cellTitle: (r) => r.article.title,
      },
    ]
    if (props.multi) {
      cols.push({ id: 'feed', label: t('rss.col_feed'), width: 110, sortable: true, muted: true, render: (r) => r.feedName, cellTitle: (r) => r.feedPath.split(SEP).join(' / ') })
    }
    cols.push({ id: 'date', label: t('rss.col_date'), width: 140, sortable: true, muted: true, render: articleDate, cellTitle: (r) => r.article.date })
    return cols
  })

  const index = () => (props.selectedKey === null ? -1 : props.rows.findIndex((r) => r.key === props.selectedKey))

  const moveTo = (i: number) => {
    const n = props.rows.length
    if (!n) return
    const j = Math.min(n - 1, Math.max(0, i))
    props.onOpen(props.rows[j]!)
    api?.scrollToIndex(j)
  }

  const rowEl = (key: string) => [...(grid?.querySelectorAll<HTMLElement>('.ft-row') ?? [])].find((el) => el.dataset.key === key)

  const onKeyDown = (e: KeyboardEvent) => {
    if (e.altKey || e.ctrlKey || e.metaKey) return
    const i = index()
    const page = Math.max(1, Math.floor((grid?.clientHeight ?? 280) / (props.compact ? 56 : 28)) - 2)
    if (e.key === 'ContextMenu' || (e.key === 'F10' && e.shiftKey)) {
      const row = props.rows[i]
      if (!row) return
      e.preventDefault()
      const r = rowEl(row.key)?.getBoundingClientRect()
      props.onMenu(e, row, r ? { x: r.left + 24, y: r.bottom } : { x: 40, y: 120 })
      return
    }
    if (e.shiftKey) return
    switch (e.key) {
      case 'ArrowDown': moveTo(i + 1); break
      case 'ArrowUp': moveTo(i < 0 ? 0 : i - 1); break
      case 'Home': moveTo(0); break
      case 'End': moveTo(props.rows.length - 1); break
      case 'PageDown': moveTo(i + page); break
      case 'PageUp': moveTo(i - page); break
      case 'Enter': {
        const row = props.rows[i]
        if (row) props.onDownload(row)
        break
      }
      default:
        return
    }
    e.preventDefault()
  }

  return (
    <div class="rs-alist" ref={(el) => (grid = el)}>
      <DataTable<ArticleRow>
        columns={columns()}
        rows={props.rows}
        rowKey={(r) => r.key}
        rowHeight={props.compact ? 56 : 28}
        label={t('rss.articles')}
        sort={props.compact ? undefined : props.sort}
        onSort={props.compact ? undefined : props.onSort}
        widths={props.widths}
        onResize={props.compact ? undefined : props.onResize}
        selected={(k) => k === props.selectedKey}
        cursor={props.selectedKey}
        rowClass={(r) => (r.article.isRead ? undefined : 'rs-new')}
        onRowClick={(_e, r) => props.onOpen(r)}
        onRowDblClick={(_e, r) => props.onDownload(r)}
        onRowContextMenu={(e, r) => {
          e.preventDefault()
          props.onMenu(e, r)
        }}
        onKeyDown={onKeyDown}
        empty={props.empty}
        ref={(a) => (api = a)}
        class="rs-table"
      />
    </div>
  )
}
