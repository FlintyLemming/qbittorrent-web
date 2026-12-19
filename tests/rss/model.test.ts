import { describe, expect, it } from 'vitest'
import type { RssFeed, RssFolder } from '~/api/types'
import {
  applyPending,
  articleKey,
  articlesOf,
  articleTime,
  baseName,
  buildTree,
  downloadUrl,
  feedsOf,
  filterArticles,
  findNode,
  folderPaths,
  isFeed,
  isWithin,
  joinPath,
  markRead,
  movedKey,
  movedPath,
  movedRow,
  moveTargets,
  pageUrl,
  parentPath,
  safeUrl,
  sortArticles,
  unreadArticles,
  validName,
  type ArticleRow,
} from '~/pages/rss/model'

const sample = (): RssFolder => ({
  'Linux ISOs': {
    Debian: {
      uid: 'u-debian',
      url: 'https://example.org/debian.xml',
      title: 'Debian releases',
      isLoading: false,
      hasError: false,
      articles: [
        { id: 'd1', date: 'Tue, 10 Dec 2024 12:00:00 GMT', title: 'Debian 12.8', isRead: false, torrentURL: 'https://example.org/d128.torrent', link: 'https://example.org/d128' },
        { id: 'd2', date: 'Mon, 09 Dec 2024 12:00:00 GMT', title: 'Debian 12.7', isRead: true },
      ],
    },
    Arch: {
      uid: 'u-arch',
      url: 'https://example.org/arch.xml',
      isLoading: true,
      hasError: false,
      articles: [{ id: 'a1', date: '2024-12-11T08:00:00Z', title: 'Arch 2024.12.01', isRead: false, link: 'magnet:?xt=urn:btih:abc' }],
    },
  },
  'Public domain': {
    uid: 'u-pd',
    url: 'https://example.org/pd.xml',
    hasError: true,
    articles: [{ id: 'p1', date: 'not a date', title: 'Nosferatu', isRead: false }],
  },
  Empty: {},
})

describe('paths', () => {
  it('joins, splits and compares backslash paths', () => {
    expect(joinPath('', 'Feed')).toBe('Feed')
    expect(joinPath('A\\B', 'Feed')).toBe('A\\B\\Feed')
    expect(parentPath('A\\B\\Feed')).toBe('A\\B')
    expect(parentPath('Feed')).toBe('')
    expect(baseName('A\\B\\Feed')).toBe('Feed')
    expect(isWithin('A\\B', 'A')).toBe(true)
    expect(isWithin('AB', 'A')).toBe(false)
    expect(isWithin('A', 'A')).toBe(true)
    expect(isWithin('X', '')).toBe(true)
  })

  it('moves a path and what lies below it', () => {
    expect(movedPath('A\\Feed', 'A', 'B\\A')).toBe('B\\A\\Feed')
    expect(movedPath('A', 'A', 'Z')).toBe('Z')
    expect(movedPath('AB', 'A', 'Z')).toBe('AB')
    expect(movedPath('\\unread', 'A', 'Z')).toBe('\\unread')
  })

  it('moves article keys and rows with their feed', () => {
    const key = articleKey('A\\Feed', 'x\\1')
    expect(movedKey(key, 'A', 'B')).toBe(articleKey('B\\Feed', 'x\\1'))
    expect(movedKey(key, 'C', 'B')).toBe(key)
    const rows = articlesOf(buildTree(sample()))
    const row = rows.find((r) => r.article.id === 'd1')!
    const moved = movedRow(row, 'Linux ISOs', 'Distros')
    expect(moved).toMatchObject({ feedPath: 'Distros\\Debian', feedName: 'Debian', key: articleKey('Distros\\Debian', 'd1') })
    expect(moved.article).toBe(row.article)
    expect(movedRow(row, 'Public domain', 'X')).toBe(row)
    expect(movedRow(row, 'Linux ISOs\\Debian', 'Linux ISOs\\Debian 12')).toMatchObject({ feedName: 'Debian 12' })
  })

  it('checks names', () => {
    expect(validName('News')).toBe(true)
    expect(validName('  ')).toBe(false)
    expect(validName('a\\b')).toBe(false)
  })
})

describe('buildTree', () => {
  it('tells feeds from folders, even a folder holding items named uid and url', () => {
    expect(isFeed({ uid: 'x', url: 'y' })).toBe(true)
    expect(isFeed({ uid: {}, url: {} } as RssFolder)).toBe(false)
  })

  it('sorts folders first, counts unread, loading and failed feeds', () => {
    const root = buildTree(sample())
    expect(root.children.map((c) => c.name)).toEqual(['Empty', 'Linux ISOs', 'Public domain'])
    expect(root.unread).toBe(3)
    expect(root.feeds).toBe(3)
    expect(root.loading).toBe(1)
    expect(root.errors).toBe(1)
    const linux = findNode(root, 'Linux ISOs')!
    expect(linux.kind).toBe('folder')
    expect(linux.kind === 'folder' && linux.children.map((c) => c.path)).toEqual(['Linux ISOs\\Arch', 'Linux ISOs\\Debian'])
    const debian = findNode(root, 'Linux ISOs\\Debian')!
    expect(debian.kind === 'feed' && debian.unread).toBe(1)
    expect(debian.id).toBe(debian.path)
    expect(findNode(root, 'Linux ISOs\\Nope')).toBeUndefined()
    expect(findNode(root, 'Public domain\\x')).toBeUndefined()
  })

  it('lists folders and move targets (never into itself)', () => {
    const root = buildTree(sample())
    expect(folderPaths(root)).toEqual(['', 'Empty', 'Linux ISOs'])
    expect(moveTargets(root, 'Linux ISOs')).toEqual(['', 'Empty'])
    expect(moveTargets(root, 'Linux ISOs\\Debian')).toEqual(['', 'Empty', 'Linux ISOs'])
    expect(feedsOf(root).map((f) => f.uid)).toEqual(['u-arch', 'u-debian', 'u-pd'])
  })

  it('never shares article objects with the answer it was built from', () => {
    const raw = sample()
    const root = buildTree(raw)
    const debian = findNode(root, 'Linux ISOs\\Debian')!
    const rawDebian = (raw['Linux ISOs'] as RssFolder).Debian as RssFeed
    expect(debian.kind === 'feed' && debian.articles[0]).not.toBe(rawDebian.articles![0])
    markRead(raw, 'Linux ISOs\\Debian', 'd1')
    expect(debian.kind === 'feed' && debian.articles[0]!.isRead).toBe(false)
  })

  it('skips article entries that are not articles, and repeated ids', () => {
    const bad = {
      uid: '1',
      url: 'https://x',
      articles: [null, 'x', { title: 'no id' }, { id: 'ok', date: '', title: 'Ok' }, { id: 'ok', date: '', title: 'Again' }],
    } as unknown as RssFolder
    const root = buildTree({ F: bad })
    expect(findNode(root, 'F')).toMatchObject({ kind: 'feed', unread: 1 })
    expect(articlesOf(findNode(root, 'F')!).map((r) => r.article.title)).toEqual(['Ok'])
  })

  it('copes with feeds without articles (withData=false)', () => {
    const root = buildTree({ F: { uid: '1', url: 'https://x' } })
    expect(findNode(root, 'F')).toMatchObject({ kind: 'feed', articles: [], unread: 0 })
  })
})

describe('articles', () => {
  it('reads RFC 2822 and ISO dates', () => {
    expect(articleTime('Tue, 10 Dec 2024 12:00:00 GMT')).toBe(Date.UTC(2024, 11, 10, 12))
    expect(articleTime('2024-12-11T08:00:00Z')).toBe(Date.UTC(2024, 11, 11, 8))
    expect(articleTime('garbage')).toBeNaN()
    expect(articleTime(undefined)).toBeNaN()
  })

  it('collects a folder’s articles and the unread view, keeping what was read meanwhile', () => {
    const root = buildTree(sample())
    expect(articlesOf(findNode(root, 'Linux ISOs')!).map((r) => r.article.id)).toEqual(['a1', 'd1', 'd2'])
    expect(unreadArticles(root, new Set()).map((r) => r.article.id)).toEqual(['a1', 'd1', 'p1'])
    const kept = new Set([articleKey('Linux ISOs\\Debian', 'd2')])
    expect(unreadArticles(root, kept).map((r) => r.article.id)).toEqual(['a1', 'd1', 'd2', 'p1'])
  })

  it('sorts by date (undated last either way), title or feed, stably', () => {
    const rows = unreadArticles(buildTree(sample()), new Set())
    expect(sortArticles(rows, { col: 'date', desc: true }).map((r) => r.article.id)).toEqual(['a1', 'd1', 'p1'])
    expect(sortArticles(rows, { col: 'date', desc: false }).map((r) => r.article.id)).toEqual(['d1', 'a1', 'p1'])
    expect(sortArticles(rows, { col: 'title', desc: false }).map((r) => r.article.id)).toEqual(['a1', 'd1', 'p1'])
    expect(sortArticles(rows, { col: 'feed', desc: true }).map((r) => r.feedName)).toEqual(['Public domain', 'Debian', 'Arch'])
  })

  it('filters on title, feed and author', () => {
    const rows = unreadArticles(buildTree(sample()), new Set())
    expect(filterArticles(rows, 'debian').map((r) => r.article.id)).toEqual(['d1'])
    expect(filterArticles(rows, '  ')).toBe(rows)
    expect(filterArticles(rows, 'public').map((r) => r.article.id)).toEqual(['p1'])
  })
})

describe('read marks', () => {
  it('marks one article, a feed or a folder read in place', () => {
    const raw = sample()
    expect(markRead(raw, 'Linux ISOs\\Debian', 'd1')).toBe(true)
    expect(markRead(raw, 'Linux ISOs\\Debian', 'd1')).toBe(false)
    expect(buildTree(raw).unread).toBe(2)
    expect(markRead(raw, 'Linux ISOs')).toBe(true)
    expect(buildTree(raw).unread).toBe(1)
    expect(markRead(raw, '')).toBe(true)
    expect(buildTree(raw).unread).toBe(0)
    expect(markRead(raw, 'Nope\\Feed')).toBe(false)
  })

  it('re-applies pending marks to a stale answer until they expire', () => {
    const pending = [
      { path: 'Public domain', until: 2000 },
      { path: 'Linux ISOs\\Arch', articleId: 'a1', until: 500 },
    ]
    const raw = sample()
    const left = applyPending(raw, pending, 1000)
    expect(left).toEqual([{ path: 'Public domain', until: 2000 }])
    const root = buildTree(raw)
    expect(findNode(root, 'Public domain')!.unread).toBe(0)
    expect(findNode(root, 'Linux ISOs\\Arch')!.unread).toBe(1)
  })
})

describe('links', () => {
  it('allows web and magnet links only, resolving relative ones', () => {
    expect(safeUrl('https://a.example/x')).toBe('https://a.example/x')
    expect(safeUrl('javascript:alert(1)')).toBeNull()
    expect(safeUrl('data:text/html,hi')).toBeNull()
    expect(safeUrl('/x', 'https://a.example/feed/')).toBe('https://a.example/x')
    expect(safeUrl('/x')).toBeNull()
    expect(safeUrl('  ')).toBeNull()
  })

  it('downloads the torrent URL, else the link; opens only page links', () => {
    const rows: ArticleRow[] = articlesOf(buildTree(sample()))
    const d1 = rows.find((r) => r.article.id === 'd1')!.article
    const a1 = rows.find((r) => r.article.id === 'a1')!.article
    const p1 = rows.find((r) => r.article.id === 'p1')!.article
    expect(downloadUrl(d1)).toBe('https://example.org/d128.torrent')
    expect(downloadUrl(a1)).toBe('magnet:?xt=urn:btih:abc')
    expect(downloadUrl(p1)).toBeNull()
    expect(pageUrl(d1)).toBe('https://example.org/d128')
    expect(pageUrl(a1)).toBeNull()
  })
})
