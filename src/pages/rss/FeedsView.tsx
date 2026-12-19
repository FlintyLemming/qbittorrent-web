import { createEffect, createMemo, createSignal, Match, on, onCleanup, Show, Switch, type JSX } from 'solid-js'
import * as rssApi from '~/api/rss'
import { t } from '~/i18n'
import { persisted } from '~/state/persist'
import { startPolling } from '~/state/poll'
import { narrow } from '~/state/viewport'
import { Button, IconButton } from '~/ui/Button'
import { reportError } from '~/lib/errors'
import { nextSort, type SortState } from '~/ui/DataTable'
import { Counted, Spinner } from '~/ui/Feedback'
import { setFocusHome } from '~/ui/focus'
import { openContextMenu, openMenuFrom, type MenuItem } from '~/ui/Menu'
import { SearchBox } from '~/ui/SearchBox'
import { Splitter } from '~/ui/Splitter'
import { ArticleList } from './ArticleList'
import { ArticleReader } from './ArticleReader'
import {
  addFeed,
  addFolder,
  articleMenu,
  deleteItem,
  downloadArticle,
  itemMenu,
  markAllRead,
  openLink,
  refreshAll,
  refreshItem,
  renameItem,
  type FeedCtx,
} from './feedActions'
import { createFeedsStore } from './feedsStore'
import { FeedTree } from './FeedTree'
import {
  articlesOf,
  baseName,
  downloadUrl,
  feedsOf,
  filterArticles,
  findNode,
  movedKey,
  movedPath,
  movedRow,
  pageUrl,
  sortArticles,
  UNREAD,
  unreadArticles,
  type ArticleRow,
} from './model'
import { createPanes } from './panes'

/** rss/items is polled this often while the page is shown (and not in a background tab). */
const POLL_MS = 5000
const TREE = { min: 150, max: 480, def: 210 }
const LIST = { min: 240, max: 960, def: 440 }

const isWidth = (n: number) => typeof n === 'number' && Number.isFinite(n) && n > 0
const isSort = (s: SortState) => !!s && ['title', 'feed', 'date'].includes(s.col) && typeof s.desc === 'boolean'
const isWidths = (w: Record<string, number>) => !!w && typeof w === 'object' && !Array.isArray(w) && Object.values(w).every(isWidth)
const isPaths = (v: string[]) => Array.isArray(v) && v.every((x) => typeof x === 'string')

type Pane = 'tree' | 'list' | 'article'

/**
 * 订阅: the feed tree | the selected node's articles | the open article, like a mail client. A phone shows one pane at
 * a time, each a level in the address so its Back goes up.
 */
export function FeedsView() {
  const store = createFeedsStore()
  onCleanup(startPolling(() => store.load(), POLL_MS))

  const [node, setNode] = persisted<string>('rss.node', UNREAD, (v) => typeof v === 'string')
  const [collapsed, setCollapsed] = persisted<string[]>('rss.collapsed', [], isPaths)
  const [treeW, setTreeW] = persisted('rss.tree.width', TREE.def, isWidth, 'rss.treeW')
  const [listW, setListW] = persisted('rss.list.width', LIST.def, isWidth, 'rss.listW')
  const [sort, setSort] = persisted<SortState>('rss.sort', { col: 'date', desc: true }, isSort)
  const [widths, setWidths] = persisted<Record<string, number>>('rss.widths', {}, isWidths)
  const [filter, setFilter] = createSignal('')
  /** Articles read while the 未读 view was open: they stay listed until the view is left. */
  const [keep, setKeep] = createSignal<ReadonlySet<string>>(new Set())
  const [reading, setReading] = createSignal<ArticleRow | null>(null)
  const panes = createPanes<Pane>('/rss', ['tree', 'list', 'article'])
  const phone = () => narrow()

  const current = createMemo(() => {
    const r = store.root()
    const n = node()
    return r && n !== UNREAD ? findNode(r, n) : undefined
  })

  const choose = (path: string) => {
    if (path === node()) return
    setNode(path)
    setKeep(new Set<string>())
    setReading(null)
  }
  /** An item was renamed or moved: what names it by path follows (the open article and the 未读 view's kept ones too). */
  const follow = (from: string, to: string) => {
    setNode((n) => movedPath(n, from, to))
    setCollapsed((c) => c.map((p) => movedPath(p, from, to)))
    setReading((r) => r && movedRow(r, from, to))
    setKeep((k) => new Set([...k].map((key) => movedKey(key, from, to))))
  }

  // The selected item went away in fresh data. A feed named after its URL takes its title after its first refresh
  // (qBittorrent renames it): the selection follows it by uid. Anything else deleted elsewhere falls back to 未读. Only
  // new data is checked: our own rename moves the selection ahead of the answer that shows the new name.
  let selUid = ''
  createEffect(() => {
    // Not cleared while the node is merely missing (that is when it is needed), only when something else is selected.
    const c = current()
    if (node() === UNREAD) selUid = ''
    else if (c) selUid = c.kind === 'feed' ? c.uid : ''
  })
  createEffect(
    on(store.version, () => {
      const r = store.root()
      if (!r) return
      // Folders deleted or renamed elsewhere are forgotten, so the remembered list does not grow forever.
      const live = collapsed().filter((p) => findNode(r, p)?.kind === 'folder')
      if (live.length !== collapsed().length) setCollapsed(live)
      const n = node()
      if (n === UNREAD || findNode(r, n)) return
      const same = selUid ? feedsOf(r).find((f) => f.uid === selUid) : undefined
      if (same) follow(n, same.path)
      else setNode(UNREAD)
    }),
  )

  const ctx: FeedCtx = {
    store,
    selected: node,
    select: choose,
    moved: follow,
  }

  const baseRows = createMemo<ArticleRow[]>(() => {
    const r = store.root()
    if (!r) return []
    if (node() === UNREAD) return unreadArticles(r, keep())
    const c = current()
    return c ? articlesOf(c) : []
  })
  const rows = createMemo(() => sortArticles(filterArticles(baseRows(), filter()), sort()))
  const multi = () => node() === UNREAD || current()?.kind === 'folder'
  const unreadHere = createMemo(() => baseRows().reduce((n, r) => (r.article.isRead ? n : n + 1), 0))
  const nodeLabel = () => (node() === UNREAD ? t('rss.unread') : baseName(node()))
  /** Unread articles of the selected node (all of them for 未读), whatever the filter shows. */
  const unreadOfNode = () => (node() === UNREAD ? store.root()?.unread : current()?.unread) ?? 0

  const markArticleRead = (row: ArticleRow) => {
    if (row.article.isRead) return
    if (node() === UNREAD) setKeep((k) => (k.has(row.key) ? k : new Set(k).add(row.key)))
    store.markReadLocal(row.feedPath, row.article.id)
    rssApi.markAsRead(row.feedPath, row.article.id).catch(reportError)
  }
  const openArticle = (row: ArticleRow) => {
    setReading(row)
    markArticleRead(row)
    if (phone()) panes.go('article')
  }
  const selectNode = (path: string, how: 'click' | 'key') => {
    choose(path)
    if (phone() && how === 'click') panes.go('list')
  }

  // A pane the address names but that has nothing to show (a reload on ?pane=article) shows the list instead, and the
  // address follows, so the back arrow goes up from what is shown.
  const pane = createMemo<Pane>(() => (panes.pane() === 'article' && !reading() ? 'list' : panes.pane()))
  createEffect(() => {
    if (panes.pane() === 'article' && !reading()) panes.go('list')
  })

  let main: HTMLDivElement | undefined
  // A dialog whose opener has gone (a menu item) hands focus back to the article list.
  onCleanup(setFocusHome(() => main?.querySelector<HTMLElement>('.rs-table')))

  const refreshMenu = (): MenuItem[] => [
    ...(node() === UNREAD
      ? []
      : [{ id: 'one', label: t('rss.refresh_named', { name: nodeLabel() }), icon: 'refresh' as const, onSelect: () => void refreshItem(ctx, node()) }]),
    { id: 'all', label: t('rss.refresh_all'), icon: 'refresh', onSelect: () => void refreshAll(ctx) },
  ]

  const emptyList = (): JSX.Element => {
    const c = current()
    if (!store.root()) return store.status() === 'error' ? t('rss.load_failed') : <Spinner />
    if (filter().trim() && baseRows().length) return t('rss.no_match')
    if (node() === UNREAD) return t('rss.no_unread')
    if (c?.kind === 'feed' && c.loading) return t('rss.feed_updating')
    if (c?.kind === 'feed' && c.error) return t('rss.feed_error')
    if (c?.kind === 'folder' && c.feeds === 0) return t('rss.folder_empty')
    return t('rss.no_articles')
  }

  const toolbar = () => (
    <Switch>
      <Match when={!phone()}>
        <Button variant="primary" icon="plus" onClick={() => void addFeed(ctx)}>
          {t('rss.new_feed')}
        </Button>
        <Button icon="folder" onClick={() => void addFolder(ctx)}>
          {t('rss.new_folder')}
        </Button>
        <div class="vsep" />
        <Button icon="refresh" caret aria-haspopup="menu" onClick={(e) => openMenuFrom(e, refreshMenu())}>
          {t('common.refresh')}
        </Button>
        <Button icon="check" disabled={!(unreadOfNode() > 0)} onClick={() => void markAllRead(ctx, node())}>
          {t('rss.mark_read')}
        </Button>
        <Button icon="delete" disabled={!current()} onClick={() => void deleteItem(ctx, node())}>
          {t('common.delete')}
        </Button>
        <Button caret aria-haspopup="menu" disabled={!store.root()} onClick={(e) => openMenuFrom(e, itemMenu(ctx, node()))}>
          {t('common.more')}
        </Button>
        <div class="sp" />
        <SearchBox value={filter()} onInput={setFilter} placeholder={t('rss.filter')} width={200} />
      </Match>
      <Match when={pane() === 'tree'}>
        <Button variant="primary" icon="plus" onClick={() => void addFeed(ctx)}>
          {t('rss.new_feed')}
        </Button>
        <IconButton icon="folder" label={t('rss.new_folder')} onClick={() => void addFolder(ctx)} />
        <IconButton icon="refresh" label={t('rss.refresh_all')} onClick={() => void refreshAll(ctx)} />
        <div class="sp" />
        <IconButton icon="more" label={t('common.more')} aria-haspopup="menu" onClick={(e) => openMenuFrom(e, itemMenu(ctx, UNREAD))} />
      </Match>
      <Match when={pane() === 'list'}>
        <IconButton icon="back" label={t('rss.back')} onClick={() => panes.back()} />
        <span class="rs-tools-title">{nodeLabel()}</span>
        <div class="sp" />
        <IconButton icon="refresh" label={t('common.refresh')} onClick={() => void refreshItem(ctx, node())} />
        <IconButton icon="more" label={t('common.more')} aria-haspopup="menu" onClick={(e) => openMenuFrom(e, itemMenu(ctx, node()))} />
      </Match>
      <Match when={pane() === 'article' && reading()}>
        {(row) => (
          <>
            <IconButton icon="back" label={t('rss.back')} onClick={() => panes.back()} />
            <span class="rs-tools-title">{row().feedName}</span>
            <div class="sp" />
            <Button variant="primary" icon="download" disabled={!downloadUrl(row().article)} onClick={() => downloadArticle(downloadUrl(row().article)!)}>
              {t('rss.download')}
            </Button>
            <IconButton icon="external" label={t('rss.open_link')} disabled={!pageUrl(row().article)} onClick={() => openLink(pageUrl(row().article)!)} />
            <IconButton icon="more" label={t('common.more')} aria-haspopup="menu" onClick={(e) => openMenuFrom(e, articleMenu(row(), markArticleRead))} />
          </>
        )}
      </Match>
    </Switch>
  )

  return (
    <div class="rs-feeds">
      <div class="rs-tools">
        <div class="bar2" role="toolbar" aria-label={t('rss.toolbar')}>
          {toolbar()}
        </div>
      </div>
      <div class="rs-body" data-pane={phone() ? pane() : undefined} ref={main}>
        <aside class="side rs-side" style={phone() ? undefined : { width: `${treeW()}px` }}>
          <FeedTree
            root={store.root()}
            status={store.status()}
            error={store.error()}
            selected={node()}
            collapsed={collapsed()}
            onToggle={(path, open) => setCollapsed((c) => (open ? c.filter((p) => p !== path) : c.includes(path) ? c : [...c, path]))}
            onSelect={selectNode}
            onMenu={(e, path, at) => openContextMenu(e, itemMenu(ctx, path), { label: path === UNREAD ? t('rss.unread') : baseName(path), at })}
            onDelete={(path) => void deleteItem(ctx, path)}
            onRename={(path) => void renameItem(ctx, path)}
            onRetry={() => void store.retry()}
          />
        </aside>
        <Splitter dir="x" value={treeW()} min={TREE.min} max={TREE.max} onChange={setTreeW} label={t('rss.resize_tree')} />
        <section class="rs-list" style={phone() ? undefined : { width: `${listW()}px` }} aria-label={t('rss.articles')}>
          <ArticleList
            rows={rows()}
            multi={multi()}
            compact={phone()}
            selectedKey={reading()?.key ?? null}
            onOpen={openArticle}
            onDownload={(r) => {
              const url = downloadUrl(r.article)
              if (url) downloadArticle(url)
            }}
            onMenu={(e, r, at) => openContextMenu(e, articleMenu(r, markArticleRead), { label: r.article.title || t('rss.untitled'), at })}
            sort={sort()}
            onSort={(col) => setSort(nextSort(sort(), col, col === 'date'))}
            widths={widths()}
            onResize={(col, w) => setWidths((m) => ({ ...m, [col]: w }))}
            empty={emptyList()}
          />
        </section>
        <Splitter dir="x" value={listW()} min={LIST.min} max={LIST.max} onChange={setListW} label={t('rss.resize_list')} />
        <section class="rs-reader">
          <ArticleReader row={reading()} onDownload={downloadArticle} showActions={!phone()} />
        </section>
      </div>
      <div class="stat rs-stat">
        <Counted k="rss.stat_articles" values={{ n: rows().length }} />
        <Show when={unreadHere() > 0}>
          <Counted k="rss.stat_unread" values={{ n: unreadHere() }} />
        </Show>
        <span class="stat-sp" />
        <Show when={(store.root()?.loading ?? 0) > 0}>
          <span class="rs-stat-busy">
            <span class="spinner rs-spin" aria-hidden="true" />
            {t('rss.stat_updating', { n: store.root()!.loading })}
          </span>
        </Show>
        <Show when={store.root() && store.error()}>
          <span class="rs-stat-err" title={store.error()}>
            {t('rss.stat_stale')}
          </span>
        </Show>
      </div>
    </div>
  )
}
