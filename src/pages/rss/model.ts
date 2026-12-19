import { RSS_SEP } from '~/api/rss'
import type { RssArticle, RssFeed, RssFolder } from '~/api/types'

/**
 * The RSS feed tree as qBittorrent's rss/items gives it (nested objects, a feed recognised by its `uid`), turned into
 * sorted nodes with unread counts, plus the article lists the page shows. Pure functions: the page keeps the answer in a
 * store and rebuilds from it after every poll.
 */

/** Item paths join folder and feed names with backslashes ("Folder\\Feed"); the root folder is ''. */
export const SEP = RSS_SEP
/** The "未读" node's key: not a valid item path (no path starts with the separator). */
export const UNREAD = SEP + 'unread'

export const joinPath = (parent: string, name: string): string => (parent ? parent + SEP + name : name)
export const parentPath = (path: string): string => {
  const i = path.lastIndexOf(SEP)
  return i < 0 ? '' : path.slice(0, i)
}
export const baseName = (path: string): string => path.slice(path.lastIndexOf(SEP) + 1)
/** `path` is `ancestor` or lies below it; every path lies below the root (''). */
export const isWithin = (path: string, ancestor: string): boolean =>
  ancestor === '' || path === ancestor || path.startsWith(ancestor + SEP)
/** A path moved from `from` to `to` (a renamed or moved folder takes its contents along); others stay. */
export const movedPath = (path: string, from: string, to: string): string =>
  path === from ? to : from && path.startsWith(from + SEP) ? to + path.slice(from.length) : path

/** A name qBittorrent accepts for a feed or folder: not empty and without the separator. */
export const validName = (name: string): boolean => name.trim() !== '' && !name.includes(SEP)

export interface FeedNode {
  kind: 'feed'
  /** The path: also the store key that keeps rows mounted across polls (reconcile matches array items by `id`). */
  id: string
  name: string
  path: string
  uid: string
  url: string
  title: string
  lastBuildDate: string
  loading: boolean
  error: boolean
  articles: RssArticle[]
  unread: number
}

export interface FolderNode {
  kind: 'folder'
  id: string
  name: string
  path: string
  children: TreeNode[]
  unread: number
  /** Feeds below that are refreshing / failed: a collapsed folder still shows them. */
  loading: number
  errors: number
  feeds: number
}

export type TreeNode = FeedNode | FolderNode

/** A folder may hold items named "uid" or "url" (objects), so both must be strings. */
export function isFeed(v: RssFeed | RssFolder): v is RssFeed {
  const f = v as Partial<Record<'uid' | 'url', unknown>>
  return typeof f.uid === 'string' && typeof f.url === 'string'
}

const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' })
const byName = (a: TreeNode, b: TreeNode) =>
  a.kind !== b.kind ? (a.kind === 'folder' ? -1 : 1) : collator.compare(a.name, b.name) || (a.name < b.name ? -1 : a.name > b.name ? 1 : 0)

const unreadOf = (articles: readonly RssArticle[]) => articles.reduce((n, a) => (a.isRead ? n : n + 1), 0)

/**
 * A feed's articles as copies: the page's store must never share objects with the answer it was built from, or a read
 * mark written into that answer (markRead) would change the store behind its back, and the store, seeing no
 * difference when the tree is rebuilt, would tell no row. Entries that are not articles are skipped, and so is a
 * repeated id (qBittorrent's parser drops those too): an id names one article of its feed.
 */
function copyArticles(v: unknown): RssArticle[] {
  if (!Array.isArray(v)) return []
  const out: RssArticle[] = []
  const seen = new Set<string>()
  for (const a of v as unknown[]) {
    if (!a || typeof a !== 'object') continue
    const art = a as RssArticle
    if (typeof art.id !== 'string' && typeof art.id !== 'number') continue
    const id = String(art.id)
    if (seen.has(id)) continue
    seen.add(id)
    out.push({ ...art, id })
  }
  return out
}

function buildFolder(data: RssFolder, path: string): FolderNode {
  const children: TreeNode[] = []
  for (const [name, v] of Object.entries(data)) {
    if (!v || typeof v !== 'object') continue
    const p = joinPath(path, name)
    if (isFeed(v)) {
      const articles = copyArticles(v.articles)
      children.push({
        kind: 'feed',
        id: p,
        name,
        path: p,
        uid: v.uid,
        url: v.url,
        title: v.title ?? '',
        lastBuildDate: v.lastBuildDate ?? '',
        loading: !!v.isLoading,
        error: !!v.hasError,
        articles,
        unread: unreadOf(articles),
      })
    } else children.push(buildFolder(v, p))
  }
  children.sort(byName)
  let unread = 0
  let loading = 0
  let errors = 0
  let feeds = 0
  for (const c of children) {
    unread += c.unread
    if (c.kind === 'feed') {
      feeds++
      if (c.loading) loading++
      if (c.error) errors++
    } else {
      feeds += c.feeds
      loading += c.loading
      errors += c.errors
    }
  }
  return { kind: 'folder', id: path, name: baseName(path), path, children, unread, loading, errors, feeds }
}

/** The tree under the root folder (path ''), folders first, then by name. */
export const buildTree = (root: RssFolder): FolderNode => buildFolder(root, '')

export function findNode(root: FolderNode, path: string): TreeNode | undefined {
  if (path === '') return root
  let at: TreeNode = root
  let sofar = ''
  for (const name of path.split(SEP)) {
    if (at.kind !== 'folder') return undefined
    sofar = joinPath(sofar, name)
    const next: TreeNode | undefined = at.children.find((c) => c.path === sofar)
    if (!next) return undefined
    at = next
  }
  return at
}

/** Every feed in or below `node`, in tree order. */
export function feedsOf(node: TreeNode): FeedNode[] {
  if (node.kind === 'feed') return [node]
  return node.children.flatMap(feedsOf)
}

/** Every folder path (the root '' first), in tree order: the choices of a destination folder. */
export function folderPaths(root: FolderNode): string[] {
  const out: string[] = []
  const walk = (f: FolderNode) => {
    out.push(f.path)
    for (const c of f.children) if (c.kind === 'folder') walk(c)
  }
  walk(root)
  return out
}

/** Folders an item may move into: not itself, not below itself (a folder cannot go inside itself). */
export const moveTargets = (root: FolderNode, itemPath: string): string[] => folderPaths(root).filter((p) => !isWithin(p, itemPath))

// ---- Articles ----

export interface ArticleRow {
  /** Unique across feeds: the feed's path and the article's id. */
  key: string
  feedPath: string
  feedName: string
  article: RssArticle
  /** Milliseconds since the epoch; NaN when the feed's date could not be read. */
  time: number
}

export const articleKey = (feedPath: string, id: string): string => feedPath + '\u0000' + id

/** An article's key after its feed (or a folder above it) moved from `from` to `to`. */
export function movedKey(key: string, from: string, to: string): string {
  const i = key.indexOf('\u0000')
  return i < 0 ? key : articleKey(movedPath(key.slice(0, i), from, to), key.slice(i + 1))
}

/** A row after its feed (or a folder above it) moved: the same row when it did not. */
export function movedRow(r: ArticleRow, from: string, to: string): ArticleRow {
  const feedPath = movedPath(r.feedPath, from, to)
  return feedPath === r.feedPath ? r : { ...r, feedPath, feedName: baseName(feedPath), key: articleKey(feedPath, r.article.id) }
}

/** Feeds give RFC 2822 dates, qBittorrent (5.x) ISO ones: Date.parse reads both. */
export function articleTime(date: string | undefined): number {
  if (!date) return NaN
  const n = Date.parse(date)
  return Number.isFinite(n) ? n : NaN
}

const rowsOf = (feed: FeedNode, keep?: (a: RssArticle, key: string) => boolean): ArticleRow[] => {
  const out: ArticleRow[] = []
  for (const a of feed.articles) {
    const key = articleKey(feed.path, a.id)
    if (keep && !keep(a, key)) continue
    out.push({ key, feedPath: feed.path, feedName: feed.name, article: a, time: articleTime(a.date) })
  }
  return out
}

/** The articles of a feed, or of every feed below a folder. */
export const articlesOf = (node: TreeNode): ArticleRow[] => feedsOf(node).flatMap((f) => rowsOf(f))

/**
 * The "未读" view: unread articles of every feed, plus those read while the view was open (`keep`), so an article does
 * not leave the list the moment it is opened.
 */
export const unreadArticles = (root: FolderNode, keep: ReadonlySet<string>): ArticleRow[] =>
  feedsOf(root).flatMap((f) => rowsOf(f, (a, key) => !a.isRead || keep.has(key)))

export type ArticleSortCol = 'title' | 'feed' | 'date'
export interface ArticleSort {
  col: string
  desc: boolean
}

/** Stable sort; articles without a readable date go last whichever the direction, in the feed's own order. */
export function sortArticles(rows: readonly ArticleRow[], sort: ArticleSort): ArticleRow[] {
  const dir = sort.desc ? -1 : 1
  const idx = new Map(rows.map((r, i) => [r.key, i]))
  const cmp = (a: ArticleRow, b: ArticleRow): number => {
    if (sort.col === 'title') return dir * collator.compare(a.article.title ?? '', b.article.title ?? '')
    if (sort.col === 'feed') return dir * collator.compare(a.feedName, b.feedName) || (b.time || 0) - (a.time || 0)
    const an = Number.isNaN(a.time)
    const bn = Number.isNaN(b.time)
    if (an || bn) return an === bn ? 0 : an ? 1 : -1
    return dir * (a.time - b.time)
  }
  return [...rows].sort((a, b) => cmp(a, b) || idx.get(a.key)! - idx.get(b.key)!)
}

/** Case-insensitive match on the title, the feed's name and the author. */
export function filterArticles(rows: readonly ArticleRow[], text: string): readonly ArticleRow[] {
  const q = text.trim().toLowerCase()
  if (!q) return rows
  return rows.filter((r) => [r.article.title, r.feedName, r.article.author].some((s) => s?.toLowerCase().includes(q)))
}

// ---- Read marks ----

function feedAt(root: RssFolder, path: string): RssFeed | RssFolder | undefined {
  if (path === '') return root
  let at: RssFeed | RssFolder | undefined = root
  for (const name of path.split(SEP)) {
    if (!at || isFeed(at)) return undefined
    at = at[name]
  }
  return at
}

/**
 * Marks an article (or, without an id, every article of a feed or of the feeds below a folder) read in the raw
 * rss/items answer, in place. Returns whether anything changed.
 */
export function markRead(root: RssFolder, path: string, articleId?: string): boolean {
  const item = feedAt(root, path)
  if (!item) return false
  let changed = false
  const visit = (v: RssFeed | RssFolder) => {
    if (isFeed(v)) {
      for (const a of v.articles ?? []) {
        if ((articleId === undefined || a.id === articleId) && !a.isRead) {
          a.isRead = true
          changed = true
        }
      }
    } else for (const c of Object.values(v)) if (c && typeof c === 'object') visit(c)
  }
  visit(item)
  return changed
}

/** A read mark sent to the server, re-applied to answers that may have left before it arrived. */
export interface PendingRead {
  path: string
  articleId?: string
  until: number
}

/** Applies the marks still pending at `now` to a fresh answer; returns the ones to keep. */
export function applyPending(root: RssFolder, pending: readonly PendingRead[], now: number): PendingRead[] {
  const live = pending.filter((p) => p.until > now)
  for (const p of live) markRead(root, p.path, p.articleId)
  return live
}

// ---- Links ----

const SAFE = new Set(['http:', 'https:', 'magnet:', 'ftp:', 'mailto:'])

/** An article's link or torrent URL made absolute when it is one the browser may open; null otherwise (javascript:…). */
export function safeUrl(url: string | undefined, base?: string): string | null {
  const u = url?.trim()
  if (!u) return null
  try {
    const abs = base ? new URL(u, base) : new URL(u)
    return SAFE.has(abs.protocol) ? abs.href : null
  } catch {
    return null
  }
}

export const isMagnet = (url: string): boolean => /^magnet:/i.test(url)

/** What 下载 hands the add dialog: the torrent's URL, else the article's link (often a magnet). */
export function downloadUrl(a: RssArticle): string | null {
  return safeUrl(a.torrentURL) ?? safeUrl(a.link)
}

/** The page link of an article (what 打开链接 opens), never a magnet. */
export function pageUrl(a: RssArticle): string | null {
  const u = safeUrl(a.link)
  return u && !isMagnet(u) ? u : null
}
