/**
 * rss/*: a feed tree (folders, feeds, articles), refreshes that take a moment and bring new articles, and download
 * rules evaluated like qBittorrent's AutoDownloadRule (wildcards or regex, "must not contain", episode filter, smart
 * filter), including auto-downloading when it is switched on.
 */
import { keyed } from './diff'
import { badRequest, conflict, json, ok } from './http'
import { prefBool } from './prefs'
import { braceUuid } from './random'
import { action, reader, type Ctx, type Routes } from './route'
import { FEEDS, RULES, type ArticleSeed } from './rss-data'
import type { World } from './state'

export const RSS_SEP = '\\'

export interface Article {
  id: string
  /** Unix ms, for ordering. */
  ts: number
  title: string
  author: string
  description: string
  link: string
  torrentURL: string
  size: number
  isRead: boolean
}

export interface Feed {
  kind: 'feed'
  uid: string
  url: string
  title: string
  lastBuildDate: string
  hasError: boolean
  /** Refreshing until then (ms); the new articles land at that moment. */
  loadingUntil: number
  articles: Article[]
  upcoming: ArticleSeed[]
}

export interface Folder {
  kind: 'folder'
  children: Map<string, RssNode>
}

export type RssNode = Feed | Folder

type JsonValue = null | boolean | number | string | JsonValue[] | { [k: string]: JsonValue }

export interface RuleJson {
  enabled: boolean
  priority: number
  useRegex: boolean
  mustContain: string
  mustNotContain: string
  episodeFilter: string
  affectedFeeds: string[]
  lastMatch: string
  ignoreDays: number
  smartFilter: boolean
  previouslyMatchedEpisodes: string[]
  torrentParams: Record<string, JsonValue>
  savePath: string
  assignedCategory: string
  addPaused: boolean | null
  torrentContentLayout: string | null
}

// ---- Rule evaluation (pure) ----

const wildcard = (token: string): RegExp =>
  new RegExp(token.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*').replace(/\?/g, '.'), 'i')

function safeRegex(src: string): RegExp | null {
  try {
    return new RegExp(src, 'i')
  } catch {
    return null
  }
}

/** One expression: a regex, or space-separated wildcard tokens that must all occur. */
function matchesExpression(title: string, expr: string, useRegex: boolean): boolean {
  if (useRegex) return safeRegex(expr)?.test(title) ?? false
  return expr
    .split(/\s+/)
    .filter(Boolean)
    .every((tok) => wildcard(tok).test(title))
}

/** Regex rules keep the expression whole; wildcard rules take alternatives separated by "|". */
const alternatives = (s: string, useRegex: boolean): string[] => (s.trim() === '' ? [] : useRegex ? [s] : s.split('|').filter((x) => x.trim() !== ''))

/** Season and episode in a title ("S01E02", "1x02"), or null. */
export function episodeOf(title: string): { season: number; episode: number } | null {
  const m = /(?:^|[^0-9a-z])s?(\d{1,4})[ex](\d{1,4})(?![0-9])/i.exec(title)
  return m ? { season: Number(m[1]), episode: Number(m[2]) } : null
}

/** qBittorrent's episode filter: "1x2;8-15;20-;2x-;" — seasons prefixed "Nx", episodes single, ranges or open ranges. */
export function matchesEpisodeFilter(title: string, filter: string): boolean {
  const f = filter.trim()
  if (!f) return true
  const ep = episodeOf(title)
  if (!ep) return false
  let season = -1
  for (const raw of f.split(';')) {
    const tok = raw.trim()
    if (!tok) continue
    let eps = tok
    const s = /^(\d+)x(.*)$/i.exec(tok)
    if (s) {
      season = Number(s[1])
      eps = s[2]!
    }
    if (season !== ep.season) continue
    if (eps === '' || eps === '-') return true
    const r = /^(\d+)(?:-(\d*))?$/.exec(eps)
    if (!r) continue
    const lo = Number(r[1])
    const hi = r[2] === undefined ? lo : r[2] === '' ? Infinity : Number(r[2])
    if (ep.episode >= lo && ep.episode <= hi) return true
  }
  return false
}

export const episodeKey = (title: string): string | null => {
  const ep = episodeOf(title)
  return ep ? `${ep.season}x${ep.episode}` : null
}

export function ruleMatches(rule: Pick<RuleJson, 'useRegex' | 'mustContain' | 'mustNotContain' | 'episodeFilter' | 'smartFilter' | 'previouslyMatchedEpisodes'>, title: string): boolean {
  const must = alternatives(rule.mustContain, rule.useRegex)
  if (must.length && !must.some((e) => matchesExpression(title, e, rule.useRegex))) return false
  const not = alternatives(rule.mustNotContain, rule.useRegex)
  if (not.some((e) => matchesExpression(title, e, rule.useRegex))) return false
  if (!matchesEpisodeFilter(title, rule.episodeFilter)) return false
  if (rule.smartFilter) {
    const key = episodeKey(title)
    if (key && rule.previouslyMatchedEpisodes.includes(key)) return false
  }
  return true
}

const str = (v: unknown, d = ''): string => (typeof v === 'string' ? v : d)
const num = (v: unknown, d: number): number => (typeof v === 'number' && Number.isFinite(v) ? v : d)
const boolOr = (v: unknown, d: boolean): boolean => (typeof v === 'boolean' ? v : d)
const strList = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [])

function toJson(v: unknown): JsonValue {
  if (v === null || typeof v === 'string' || typeof v === 'boolean') return v
  if (typeof v === 'number') return Number.isFinite(v) ? v : null
  if (Array.isArray(v)) return v.map(toJson)
  if (typeof v === 'object') {
    const out: { [k: string]: JsonValue } = {}
    for (const [k, x] of Object.entries(v)) if (x !== undefined) out[k] = toJson(x)
    return out
  }
  return null
}

/** A rule as qBittorrent stores it: defaults filled in, torrentParams and the legacy fields kept in step. */
export function normalizeRule(def: Record<string, unknown>): RuleJson {
  const hasParams = typeof def.torrentParams === 'object' && def.torrentParams !== null && !Array.isArray(def.torrentParams)
  const given = hasParams ? (toJson(def.torrentParams) as Record<string, JsonValue>) : {}
  const tp: Record<string, JsonValue> = {
    category: '',
    download_limit: -1,
    download_path: '',
    inactive_seeding_time_limit: -2,
    operating_mode: 'AutoManaged',
    ratio_limit: -2,
    save_path: '',
    seeding_time_limit: -2,
    skip_checking: false,
    tags: [],
    upload_limit: -1,
    ...given,
  }
  if (!hasParams) {
    tp.save_path = str(def.savePath)
    tp.category = str(def.assignedCategory)
    if (typeof def.addPaused === 'boolean') tp.stopped = def.addPaused
    if (typeof def.torrentContentLayout === 'string') tp.content_layout = def.torrentContentLayout
  }
  const stopped = typeof tp.stopped === 'boolean' ? tp.stopped : typeof tp.paused === 'boolean' ? tp.paused : null
  return {
    enabled: boolOr(def.enabled, true),
    priority: num(def.priority, 0),
    useRegex: boolOr(def.useRegex, false),
    mustContain: str(def.mustContain),
    mustNotContain: str(def.mustNotContain),
    episodeFilter: str(def.episodeFilter),
    affectedFeeds: strList(def.affectedFeeds),
    lastMatch: str(def.lastMatch),
    ignoreDays: num(def.ignoreDays, 0),
    smartFilter: boolOr(def.smartFilter, false),
    previouslyMatchedEpisodes: strList(def.previouslyMatchedEpisodes),
    torrentParams: tp,
    savePath: str(tp.save_path),
    assignedCategory: str(tp.category),
    addPaused: stopped,
    torrentContentLayout: typeof tp.content_layout === 'string' ? tp.content_layout : null,
  }
}

// ---- State ----

const lastSegment = (path: string): string => path.slice(path.lastIndexOf(RSS_SEP) + 1)

function articleFrom(seed: ArticleSeed, ts: number, isRead: boolean): Article {
  return { id: seed.link, ts, title: seed.title, author: seed.author, description: seed.description, link: seed.link, torrentURL: seed.torrentURL, size: Math.round(seed.size), isRead }
}

/** Articles for a feed the mock has no data for: a few plausible items from its host. */
function syntheticArticles(url: string, now: number): Article[] {
  let host = url
  try {
    host = new URL(url).hostname
  } catch {
    /* keep the text */
  }
  return Array.from({ length: 5 }, (_, i) => ({
    id: `${url}#${i + 1}`,
    ts: now - i * 6 * 3600_000,
    title: `${host} — release ${5 - i}.0`,
    author: host,
    description: `<p>Release ${5 - i}.0 from <a href="${url}">${host}</a>.</p>`,
    link: `${url.replace(/\/+$/, '')}/releases/${5 - i}.0`,
    torrentURL: `${url.replace(/\/+$/, '')}/torrents/release-${5 - i}.0.torrent`,
    size: (300 + i * 170) * 1024 * 1024,
    isRead: false,
  }))
}

export class RssState {
  readonly root: Folder = { kind: 'folder', children: new Map() }
  readonly rules = new Map<string, RuleJson>()
  /** When every feed was last refreshed on the timer (ms). */
  private lastAuto: number

  constructor(now: number) {
    this.lastAuto = now
    for (const seed of FEEDS) {
      const parts = seed.path.split(RSS_SEP)
      let folder = this.root
      for (const name of parts.slice(0, -1)) {
        let next = folder.children.get(name)
        if (!next) {
          next = { kind: 'folder', children: new Map() }
          folder.children.set(name, next)
        }
        if (next.kind !== 'folder') throw new Error(`bad seed path ${seed.path}`)
        folder = next
      }
      // Articles every ~9 hours back from now; the newest few unread.
      const articles = seed.articles.map((a, i) => articleFrom(a, now - (i * 9 + (i % 3)) * 3600_000 - 600_000, i >= 4))
      folder.children.set(parts.at(-1)!, {
        kind: 'feed',
        uid: braceUuid(seed.url),
        url: seed.url,
        title: seed.title,
        lastBuildDate: seed.hasError ? '' : new Date(now - 600_000).toUTCString(),
        hasError: seed.hasError ?? false,
        loadingUntil: 0,
        articles,
        upcoming: [...seed.upcoming],
      })
    }
    for (const r of RULES) this.rules.set(r.name, normalizeRule(r.def))
  }

  /** The node at "Folder\\Feed" ('' is the root). */
  resolve(path: string): RssNode | undefined {
    if (path === '') return this.root
    let node: RssNode = this.root
    for (const name of path.split(RSS_SEP)) {
      if (node.kind !== 'folder') return undefined
      const next: RssNode | undefined = node.children.get(name)
      if (!next) return undefined
      node = next
    }
    return node
  }

  /** Every feed with its path. */
  feeds(from: RssNode = this.root, prefix = ''): { path: string; feed: Feed }[] {
    if (from.kind === 'feed') return [{ path: prefix, feed: from }]
    const out: { path: string; feed: Feed }[] = []
    for (const [name, child] of from.children) out.push(...this.feeds(child, prefix ? prefix + RSS_SEP + name : name))
    return out
  }

  feedByUrl(url: string): Feed | undefined {
    return this.feeds().find((f) => f.feed.url === url)?.feed
  }

  /** The parent folder of a path and the item's own name; null when the parent is missing. */
  parentOf(path: string): { folder: Folder; name: string } | null {
    const i = path.lastIndexOf(RSS_SEP)
    const parent = i < 0 ? this.root : this.resolve(path.slice(0, i))
    if (!parent || parent.kind !== 'folder') return null
    return { folder: parent, name: path.slice(i + 1) }
  }

  /** Lands refreshes that are due. Returns the articles that arrived, with their feeds. */
  update(now: number): { feed: Feed; article: Article }[] {
    const arrived: { feed: Feed; article: Article }[] = []
    for (const { feed } of this.feeds()) {
      if (feed.loadingUntil === 0 || feed.loadingUntil > now) continue
      feed.loadingUntil = 0
      if (feed.hasError) continue
      const next = feed.upcoming.shift()
      if (next) {
        const a = articleFrom(next, now, false)
        feed.articles.unshift(a)
        arrived.push({ feed, article: a })
      }
      feed.lastBuildDate = new Date(now).toUTCString()
    }
    return arrived
  }

  /** The periodic refresh of all feeds, every `minutes` (qBittorrent's rss_refresh_interval). */
  autoRefresh(now: number, minutes: number): void {
    if (now - this.lastAuto < Math.max(1, minutes) * 60_000) return
    this.lastAuto = now
    this.refresh(this.root, now)
  }

  /** Starts refreshing every feed under `node`; a feed the mock has no data for gets a few made-up articles. */
  refresh(node: RssNode, now: number): void {
    for (const { feed } of this.feeds(node)) {
      if (feed.loadingUntil > now) continue
      // Refreshes take 1–2.5 s; the broken feed keeps failing.
      feed.loadingUntil = now + 1000 + (feed.url.length % 4) * 500
      if (feed.articles.length === 0 && !feed.hasError && !FEEDS.some((f) => f.url === feed.url)) feed.articles = syntheticArticles(feed.url, now)
    }
  }
}

// ---- Serialisation ----

function feedJson(feed: Feed, withData: boolean, now: number): { [k: string]: JsonValue } {
  if (!withData) return { uid: feed.uid, url: feed.url }
  return {
    articles: feed.articles.map((a) => ({
      author: a.author,
      date: new Date(a.ts).toISOString(),
      description: a.description,
      id: a.id,
      isRead: a.isRead,
      link: a.link,
      title: a.title,
      torrentURL: a.torrentURL,
    })),
    hasError: feed.hasError,
    isLoading: feed.loadingUntil > now,
    lastBuildDate: feed.lastBuildDate,
    title: feed.title,
    uid: feed.uid,
    url: feed.url,
  }
}

function treeJson(folder: Folder, withData: boolean, now: number): { [k: string]: JsonValue } {
  const out = keyed<JsonValue>()
  // qBittorrent's JSON objects come out with sorted keys.
  for (const name of [...folder.children.keys()].sort()) {
    const node = folder.children.get(name)!
    out[name] = node.kind === 'feed' ? feedJson(node, withData, now) : treeJson(node, withData, now)
  }
  return out
}

/** feed name → titles of the articles a rule matches (qBittorrent keys by the feed's own name). */
export function matchingArticles(state: RssState, rule: RuleJson): Record<string, string[]> {
  const out = keyed<string[]>()
  for (const { path, feed } of state.feeds()) {
    if (!rule.affectedFeeds.includes(feed.url)) continue
    const titles = feed.articles.filter((a) => ruleMatches(rule, a.title)).map((a) => a.title)
    if (titles.length) out[lastSegment(path)] = titles
  }
  return out
}

/**
 * Auto-downloading: unread articles with a torrent link that an enabled rule matches are added (with the rule's
 * options) and marked read, as qBittorrent's AutoDownloader does.
 */
export function autoDownload(w: World, now: number): void {
  if (!prefBool(w.prefs, 'rss_processing_enabled') || !prefBool(w.prefs, 'rss_auto_downloading_enabled')) return
  const rules = [...w.rss.rules.entries()].filter(([, r]) => r.enabled).sort((a, b) => b[1].priority - a[1].priority)
  if (!rules.length) return
  for (const { feed } of w.rss.feeds()) {
    for (const article of feed.articles) {
      if (article.isRead || !article.torrentURL) continue
      const hit = rules.find(([, r]) => r.affectedFeeds.includes(feed.url) && ruleMatches(r, article.title))
      if (!hit) continue
      const [name, rule] = hit
      article.isRead = true
      rule.lastMatch = new Date(now).toUTCString()
      const key = episodeKey(article.title)
      if (rule.smartFilter && key) rule.previouslyMatchedEpisodes.push(key)
      const tp = rule.torrentParams
      w.logs.add(1, `RSS: rule "${name}" matched article "${article.title}". Adding torrent...`, now)
      w.addFromLink(article.torrentURL, now, {
        category: typeof tp.category === 'string' ? tp.category : '',
        tags: Array.isArray(tp.tags) ? tp.tags.filter((x): x is string => typeof x === 'string') : [],
        savePath: typeof tp.save_path === 'string' ? tp.save_path : '',
        // Unset: the "add stopped" preference decides.
        stopped: typeof tp.stopped === 'boolean' ? tp.stopped : undefined,
        name: article.title,
        size: article.size,
      })
    }
  }
}

// ---- Routes ----

function needNode(c: Ctx, key: string): { path: string; node: RssNode } {
  const path = c.p.need(key)
  const node = c.w.rss.resolve(path)
  if (!node || path === '') throw conflict(`Item doesn't exist: ${path}.`)
  return { path, node }
}

const isUrl = (s: string): boolean => /^(https?|ftp):\/\/[^\s/$.?#].[^\s]*$/i.test(s)

export const rssRoutes: Routes = {
  'rss/items': reader((c) => json(treeJson(c.w.rss.root, c.p.bool('withData') ?? false, c.now))),
  'rss/addFolder': action((c) => {
    const path = c.p.need('path').trim()
    if (!path || path.split(RSS_SEP).some((s) => !s)) throw conflict(`Incorrect RSS Item path: ${path}.`)
    if (c.w.rss.resolve(path)) throw conflict(`RSS item with given path already exists: ${path}.`)
    const parent = c.w.rss.parentOf(path)
    if (!parent) throw conflict(`Parent folder doesn't exist: ${path}.`)
    parent.folder.children.set(parent.name, { kind: 'folder', children: new Map() })
    return ok()
  }),
  'rss/addFeed': action((c) => {
    const url = c.p.need('url').trim()
    const path = (c.p.get('path') ?? '').trim() || url
    if (!isUrl(url)) throw conflict(`Invalid feed URL: ${url}`)
    if (c.w.rss.feedByUrl(url)) throw conflict(`RSS feed with given URL already exists: ${url}.`)
    if (c.w.rss.resolve(path)) throw conflict(`RSS item with given path already exists: ${path}.`)
    const parent = c.w.rss.parentOf(path)
    if (!parent) throw conflict(`Parent folder doesn't exist: ${path}.`)
    const seed = FEEDS.find((f) => f.url === url)
    const feed: Feed = {
      kind: 'feed',
      uid: braceUuid(url + c.now),
      url,
      title: seed?.title ?? '',
      lastBuildDate: '',
      hasError: seed?.hasError ?? false,
      loadingUntil: 0,
      articles: seed ? seed.articles.map((a, i) => articleFrom(a, c.now - i * 9 * 3600_000, false)) : [],
      upcoming: seed ? [...seed.upcoming] : [],
    }
    parent.folder.children.set(parent.name, feed)
    c.w.rss.refresh(feed, c.now)
    return ok()
  }),
  'rss/setFeedURL': action(
    (c) => {
      const { node } = needNode(c, 'path')
      const url = c.p.need('url').trim()
      if (node.kind !== 'feed') throw conflict('Feed doesn\'t exist.')
      if (!isUrl(url)) throw conflict(`Invalid feed URL: ${url}`)
      if (url === node.url) return ok()
      if (c.w.rss.feedByUrl(url)) throw conflict(`RSS feed with given URL already exists: ${url}.`)
      node.url = url
      node.hasError = false
      node.articles = []
      c.w.rss.refresh(node, c.now)
      return ok()
    },
    { since: '2.9.1' },
  ),
  'rss/removeItem': action((c) => {
    const path = c.p.need('path')
    if (path === '') throw conflict('Cannot remove root folder.')
    const node = c.w.rss.resolve(path)
    const parent = c.w.rss.parentOf(path)
    if (!node || !parent) throw conflict(`Item doesn't exist: ${path}.`)
    parent.folder.children.delete(parent.name)
    return ok()
  }),
  'rss/moveItem': action((c) => {
    const from = c.p.need('itemPath')
    const to = c.p.need('destPath').trim()
    if (from === '') throw conflict('Cannot move root folder.')
    const node = c.w.rss.resolve(from)
    const src = c.w.rss.parentOf(from)
    if (!node || !src) throw conflict(`Item doesn't exist: ${from}.`)
    if (!to || to.split(RSS_SEP).some((s) => !s)) throw conflict(`Incorrect RSS Item path: ${to}.`)
    if (to === from) return ok()
    if (to.startsWith(from + RSS_SEP)) throw conflict(`Incorrect RSS Item path: ${to}.`)
    if (c.w.rss.resolve(to)) throw conflict(`RSS item with given path already exists: ${to}.`)
    const dest = c.w.rss.parentOf(to)
    if (!dest) throw conflict(`Parent folder doesn't exist: ${to}.`)
    src.folder.children.delete(src.name)
    dest.folder.children.set(dest.name, node)
    return ok()
  }),
  'rss/markAsRead': action((c) => {
    const path = c.p.need('itemPath')
    const node = c.w.rss.resolve(path)
    if (!node) return ok()
    const id = c.p.get('articleId')
    for (const { feed } of c.w.rss.feeds(node)) {
      for (const a of feed.articles) if (id === undefined || a.id === id) a.isRead = true
    }
    return ok()
  }),
  'rss/refreshItem': action((c) => {
    const path = c.p.need('itemPath')
    const node = c.w.rss.resolve(path)
    if (!node) throw conflict(`Item doesn't exist: ${path}.`)
    c.w.rss.refresh(node, c.now)
    return ok()
  }),
  'rss/rules': reader((c) => {
    const out = keyed<RuleJson>()
    for (const name of [...c.w.rss.rules.keys()].sort()) out[name] = c.w.rss.rules.get(name)!
    return json(out)
  }),
  'rss/setRule': action((c) => {
    const name = c.p.need('ruleName').trim()
    if (!name) throw badRequest('Invalid rule name')
    let def: unknown
    try {
      def = JSON.parse(c.p.need('ruleDef'))
    } catch {
      throw badRequest('Invalid rule definition: not JSON')
    }
    if (typeof def !== 'object' || def === null || Array.isArray(def)) throw badRequest('Invalid rule definition: not an object')
    c.w.rss.rules.set(name, normalizeRule(def as Record<string, unknown>))
    autoDownload(c.w, c.now)
    return ok()
  }),
  'rss/renameRule': action((c) => {
    const from = c.p.need('ruleName')
    const to = c.p.need('newRuleName').trim()
    const rule = c.w.rss.rules.get(from)
    // qBittorrent ignores unknown rules and taken names silently.
    if (!rule || !to || c.w.rss.rules.has(to)) return ok()
    c.w.rss.rules.delete(from)
    c.w.rss.rules.set(to, rule)
    return ok()
  }),
  'rss/removeRule': action((c) => {
    c.w.rss.rules.delete(c.p.need('ruleName'))
    return ok()
  }),
  'rss/matchingArticles': reader((c) => {
    const rule = c.w.rss.rules.get(c.p.need('ruleName'))
    return json(rule ? matchingArticles(c.w.rss, rule) : {})
  }),
}
