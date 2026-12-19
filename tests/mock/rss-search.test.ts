// @vitest-environment node
import { afterEach, describe, expect, it } from 'vitest'
import { startMock, type Harness } from './harness'

type Feed = { uid: string; url: string; title?: string; isLoading?: boolean; hasError?: boolean; articles?: { id: string; title: string; isRead: boolean; torrentURL: string; date: string; description: string }[] }
type Tree = { [name: string]: Feed | Tree }

let h: Harness
afterEach(() => h?.close())

const items = async (withData = true): Promise<Tree> => (await h.get('rss/items', { withData })).json<Tree>()

describe('rss/*', () => {
  it('serves two folders of feeds with articles', async () => {
    h = await startMock()
    await h.login()
    const tree = await items()
    expect(Object.keys(tree)).toEqual(['Academic Torrents', 'Linux', 'Media'])
    const linux = tree.Linux as Tree
    const dw = linux['DistroWatch Torrents'] as Feed
    expect(dw.uid).toMatch(/^\{[0-9a-f-]{36}\}$/)
    expect(dw.articles!.length).toBe(15)
    expect(dw.articles![0]!.torrentURL).toMatch(/\.torrent$/)
    expect(dw.articles![0]!.description).toContain('<p>')
    expect(new Date(dw.articles![0]!.date).getTime()).toBeGreaterThan(new Date(dw.articles![1]!.date).getTime())
    expect(dw.articles!.some((a) => !a.isRead)).toBe(true)
    expect(((tree.Media as Tree)['Blender Studio'] as Feed).hasError).toBe(true)
    const bare = (await items(false)).Linux as Tree
    expect(bare['DistroWatch Torrents']).toEqual({ uid: dw.uid, url: dw.url })
  })

  it('adds, moves, renames and removes items with qBittorrent errors', async () => {
    h = await startMock()
    await h.login()
    expect((await h.post('rss/addFolder', { path: 'Linux' })).status).toBe(409)
    expect((await h.post('rss/addFolder', { path: 'Nope\\Sub' })).status).toBe(409)
    expect((await h.post('rss/addFolder', { path: 'Podcasts' })).status).toBe(200)
    expect((await h.post('rss/addFeed', { url: 'https://distrowatch.com/news/torrents.xml', path: 'Again' })).status).toBe(409)
    expect((await h.post('rss/addFeed', { url: 'https://feeds.example.org/show.xml', path: 'Podcasts\\Show' })).status).toBe(200)
    let tree = await items()
    const show = (tree.Podcasts as Tree).Show as Feed
    expect(show.isLoading).toBe(true)
    expect(show.articles!.length).toBe(5)
    await h.post('rss/moveItem', { itemPath: 'Podcasts\\Show', destPath: 'Show' })
    await h.post('rss/setFeedURL', { path: 'Show', url: 'https://feeds.example.org/other.xml' })
    expect((await h.post('rss/moveItem', { itemPath: 'Linux', destPath: 'Linux\\Inner' })).status).toBe(409)
    expect((await h.post('rss/removeItem', { path: 'Nope' })).status).toBe(409)
    await h.post('rss/removeItem', { path: 'Podcasts' })
    tree = await items()
    expect(Object.keys(tree)).toEqual(['Academic Torrents', 'Linux', 'Media', 'Show'])
    expect((tree.Show as Feed).url).toBe('https://feeds.example.org/other.xml')
  })

  it('marks read, and refreshes with a new article arriving after loading', async () => {
    h = await startMock()
    await h.login()
    await h.post('rss/markAsRead', { itemPath: 'Linux' })
    let dw = ((await items()).Linux as Tree)['DistroWatch Torrents'] as Feed
    expect(dw.articles!.every((a) => a.isRead)).toBe(true)
    await h.post('rss/refreshItem', { itemPath: 'Linux\\DistroWatch Torrents' })
    dw = ((await items()).Linux as Tree)['DistroWatch Torrents'] as Feed
    expect(dw.isLoading).toBe(true)
    h.advance(3000)
    dw = ((await items()).Linux as Tree)['DistroWatch Torrents'] as Feed
    expect(dw.isLoading).toBe(false)
    expect(dw.articles!.length).toBe(16)
    expect(dw.articles![0]).toMatchObject({ title: 'ubuntu-25.04-beta-desktop-amd64.iso', isRead: false })
  })

  it('stores rules, previews matches and auto-downloads when enabled', async () => {
    h = await startMock()
    await h.login()
    const rules = (await h.get('rss/rules')).json<Record<string, Record<string, unknown>>>()
    expect(Object.keys(rules)).toEqual(['Caminandes episodes', 'Film noir', 'Ubuntu desktop ISOs'])
    expect(rules['Caminandes episodes']).toMatchObject({ enabled: true, assignedCategory: 'Movies/Blender', torrentParams: { category: 'Movies/Blender' } })
    const ubuntu = (await h.get('rss/matchingArticles', { ruleName: 'Ubuntu desktop ISOs' })).json<Record<string, string[]>>()
    expect(ubuntu['DistroWatch Torrents']).toEqual(['ubuntu-24.10-desktop-amd64.iso', 'ubuntu-24.04.1-desktop-amd64.iso'])
    expect((await h.get('rss/matchingArticles', { ruleName: 'Nope' })).json()).toEqual({})

    await h.post('rss/setRule', { ruleName: 'Pioneer', ruleDef: JSON.stringify({ mustContain: 'Pioneer One', episodeFilter: '1x4-;', affectedFeeds: ['https://vodo.net/feeds/public'] }) })
    expect((await h.get('rss/matchingArticles', { ruleName: 'Pioneer' })).json()).toEqual({ VODO: ['Pioneer One S01E04', 'Pioneer One S01E05', 'Pioneer One S01E06'] })
    expect((await h.post('rss/setRule', { ruleName: 'Bad', ruleDef: '[' })).status).toBe(400)
    await h.post('rss/renameRule', { ruleName: 'Pioneer', newRuleName: 'Pioneer One' })
    await h.post('rss/removeRule', { ruleName: 'Film noir' })
    expect(Object.keys((await h.get('rss/rules')).json<object>())).toEqual(['Caminandes episodes', 'Pioneer One', 'Ubuntu desktop ISOs'])

    // Auto-downloading adds the unread matches with the rule's options and marks them read.
    await h.post('app/setPreferences', { json: JSON.stringify({ rss_auto_downloading_enabled: true }) })
    h.advance(1000)
    const added = (await h.get('torrents/info', { category: 'Linux/Ubuntu' })).json<{ name: string; state: string; tags: string }[]>()
    expect(added.find((t) => t.name === 'ubuntu-24.10-desktop-amd64.iso')).toMatchObject({ state: 'stoppedDL', tags: 'iso' })
    const dw = ((await items()).Linux as Tree)['DistroWatch Torrents'] as Feed
    expect(dw.articles!.find((a) => a.title === 'ubuntu-24.10-desktop-amd64.iso')!.isRead).toBe(true)
    expect((await h.get('rss/rules')).json<Record<string, { lastMatch: string }>>()['Ubuntu desktop ISOs']!.lastMatch).not.toBe('')
  })
})

type Status = { id: number; status: string; total: number }
type Results = { status: string; total: number; results: Record<string, unknown>[] }

describe('search/*', () => {
  it('lists plugins and runs a search that fills up over a few seconds', async () => {
    h = await startMock()
    await h.login()
    const plugins = (await h.get('search/plugins')).json<{ name: string; enabled: boolean; supportedCategories: { id: string; name: string }[] }[]>()
    expect(plugins.map((p) => p.name)).toEqual(['linuxtracker', 'archiveorg'])
    expect(plugins[1]!.supportedCategories).toContainEqual({ id: 'movies', name: 'Movies' })
    const { id } = (await h.post('search/start', { pattern: 'ubuntu', plugins: 'enabled', category: 'all' })).json<{ id: number }>()
    h.advance(1000)
    const early = (await h.get('search/status', { id })).json<Status[]>()[0]!
    expect(early.status).toBe('Running')
    h.advance(10_000)
    const done = (await h.get('search/results', { id })).json<Results>()
    expect(done.status).toBe('Stopped')
    expect(done.total).toBeGreaterThanOrEqual(40)
    expect(done.total).toBeGreaterThan(early.total)
    expect(done.results[0]).toMatchObject({ engineName: expect.any(String), pubDate: expect.any(Number), siteUrl: expect.stringMatching(/^https:/) })
    expect(done.results.some((r) => String(r.fileName).startsWith('ubuntu-24.04.1-desktop-amd64'))).toBe(true)
    const page = (await h.get('search/results', { id, offset: 10, limit: 5 })).json<Results>()
    expect(page.results).toEqual(done.results.slice(10, 15))
    expect((await h.get('search/results', { id, offset: 10_000 })).status).toBe(409)
    // A result's link adds a torrent with the result's name.
    const pick = done.results.find((r) => String(r.fileUrl).startsWith('https://'))!
    await h.post('torrents/add', { urls: String(pick.fileUrl) })
    expect([...h.world.torrents.values()].some((t) => t.name === pick.fileName || t.name.startsWith(String(pick.fileName)))).toBe(true)
    await h.post('search/delete', { id })
    expect((await h.get('search/status', { id })).status).toBe(404)
  })

  it('stops jobs, limits concurrent ones and manages plugins', async () => {
    h = await startMock()
    await h.login()
    const ids: number[] = []
    for (let i = 0; i < 5; i++) ids.push((await h.post('search/start', { pattern: `q${i}`, plugins: 'all', category: 'all' })).json<{ id: number }>().id)
    expect((await h.post('search/start', { pattern: 'one too many', plugins: 'all', category: 'all' })).status).toBe(409)
    await h.post('search/stop', { id: ids[0]! })
    expect((await h.get('search/status', { id: ids[0]! })).json<Status[]>()[0]!.status).toBe('Stopped')
    expect((await h.get('search/status')).json<Status[]>()).toHaveLength(5)
    expect((await h.post('search/start', { pattern: 'zzz', plugins: 'all', category: 'all' })).status).toBe(200)

    await h.post('search/enablePlugin', { names: 'archiveorg', enable: false })
    await h.post('search/installPlugin', { sources: 'https://raw.githubusercontent.com/example/plugins/master/academictorrents.py' })
    await h.post('search/updatePlugins')
    await h.post('search/uninstallPlugin', { names: 'linuxtracker' })
    const plugins = (await h.get('search/plugins')).json<{ name: string; enabled: boolean; version: string }[]>()
    expect(plugins.map((p) => [p.name, p.enabled, p.version])).toEqual([
      ['archiveorg', false, '1.5'],
      ['academictorrents', true, '1.0'],
    ])
  })

  it('answers 409 when Python is missing', async () => {
    h = await startMock({ noPython: true })
    await h.login()
    const r = await h.post('search/start', { pattern: 'x', plugins: 'all', category: 'all' })
    expect(r.status).toBe(409)
    expect(r.text).toMatch(/Python/)
  })
})
