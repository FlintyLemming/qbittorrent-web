import { cleanup, fireEvent, render, screen, waitFor, within } from '@solidjs/testing-library'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import * as appApi from '~/api/app'
import * as rssApi from '~/api/rss'
import { ApiError } from '~/api/http'
import type { RssFolder, RssRule } from '~/api/types'
import { resetFeedsCache } from '~/pages/rss/feedsStore'
import RssPage from '~/pages/rss/RssPage'
import { openAddDialog } from '~/pages/torrents/actions'
import { loadQbPrefs } from '~/state/qbprefs'
import { initRouter, navigate, route } from '~/state/router'
import { initViewport } from '~/state/viewport'

vi.mock('~/api/rss', () => ({
  RSS_SEP: '\\',
  items: vi.fn(),
  addFolder: vi.fn(async () => ''),
  addFeed: vi.fn(async () => ''),
  setFeedURL: vi.fn(async () => ''),
  removeItem: vi.fn(async () => ''),
  moveItem: vi.fn(async () => ''),
  markAsRead: vi.fn(async () => ''),
  refreshItem: vi.fn(async () => ''),
  rules: vi.fn(),
  setRule: vi.fn(async () => ''),
  renameRule: vi.fn(async () => ''),
  removeRule: vi.fn(async () => ''),
  matchingArticles: vi.fn(async () => ({ Debian: ['Debian 12.8 netinst'] })),
}))
vi.mock('~/api/app', () => ({
  preferences: vi.fn(async () => ({ rss_processing_enabled: true, rss_auto_downloading_enabled: true })),
  setPreferences: vi.fn(async () => ''),
}))
vi.mock('~/pages/torrents/actions', () => ({ openAddDialog: vi.fn(async () => {}) }))

const feeds = (): RssFolder => ({
  Linux: {
    Debian: {
      uid: 'u1',
      url: 'https://example.org/debian.xml',
      articles: [
        {
          id: 'd1',
          date: '2024-12-10T12:00:00Z',
          title: 'Debian 12.8 netinst',
          isRead: false,
          torrentURL: 'https://example.org/d128.torrent',
          link: 'https://example.org/news/d128',
          description: '<p>Point release <script>alert(1)</script><img src="https://cdn.example/x.png" alt="logo"></p>',
        },
        { id: 'd2', date: '2024-12-01T12:00:00Z', title: 'Debian 12.7', isRead: true, description: 'Old\nnews' },
      ],
    },
  },
  Films: {
    uid: 'u2',
    url: 'https://example.org/films.xml',
    articles: [{ id: 'f1', date: '2024-12-11T12:00:00Z', title: 'Nosferatu (1922)', isRead: false, link: 'magnet:?xt=urn:btih:abc' }],
  },
})

const rule = (over: Partial<RssRule> = {}): RssRule => ({
  enabled: true,
  useRegex: false,
  mustContain: 'netinst',
  mustNotContain: '',
  episodeFilter: '',
  affectedFeeds: ['https://example.org/debian.xml'],
  lastMatch: '',
  ignoreDays: 0,
  smartFilter: false,
  previouslyMatchedEpisodes: [],
  torrentParams: { category: '', tags: [], save_path: '' },
  ...over,
})

beforeEach(() => {
  localStorage.clear()
  resetFeedsCache()
  vi.clearAllMocks()
  vi.mocked(rssApi.items).mockImplementation(async () => feeds())
  vi.mocked(rssApi.rules).mockImplementation(async () => ({ 'Debian ISOs': rule(), 'Old films': rule({ enabled: false, mustContain: 'film' }) }))
  initRouter()
})
afterEach(cleanup)

const treeItem = (path: string) => document.querySelector<HTMLElement>(`[role=treeitem][data-path="${path.replace(/\\/g, '\\\\')}"]`)!

describe('feeds view', () => {
  it('shows the tree with unread counts and the unread articles of every feed', async () => {
    navigate('/rss')
    render(() => <RssPage sub={route().sub} />)
    await screen.findByText('Debian', { selector: '.tn' })
    expect(within(treeItem('\\unread')).getByText('2')).toBeTruthy()
    expect(within(treeItem('Linux')).getByText('1')).toBeTruthy()
    expect(treeItem('Linux').getAttribute('aria-expanded')).toBe('true')
    // 未读: newest first, with the feed column.
    const titles = [...document.querySelectorAll('.rs-at-t')].map((e) => e.textContent)
    expect(titles).toEqual(['Nosferatu (1922)', 'Debian 12.8 netinst'])
    expect(screen.getByRole('columnheader', { name: '订阅源' })).toBeTruthy()
  })

  it('opens an article sanitized, marks it read and keeps it listed', async () => {
    navigate('/rss')
    render(() => <RssPage sub={route().sub} />)
    fireEvent.click(await screen.findByText('Debian 12.8 netinst'))
    expect(rssApi.markAsRead).toHaveBeenCalledWith('Linux\\Debian', 'd1')
    const article = await screen.findByRole('article')
    expect(within(article).getByRole('heading').textContent).toBe('Debian 12.8 netinst')
    const body = article.querySelector('.rs-desc')!
    expect(body.querySelector('script, img')).toBeNull()
    const imgLink = body.querySelector('a.rs-img')!
    expect(imgLink.getAttribute('href')).toBe('https://cdn.example/x.png')
    expect(imgLink.getAttribute('rel')).toBe('noopener noreferrer')
    // Read now: the count drops, the row stays in the 未读 view.
    await waitFor(() => expect(within(treeItem('\\unread')).getByText('1')).toBeTruthy())
    expect(screen.getByText('Debian 12.8 netinst', { selector: '.rs-at-t' })).toBeTruthy()

    fireEvent.click(within(article).getByRole('button', { name: /下载/ }))
    expect(openAddDialog).toHaveBeenCalledWith({ urls: 'https://example.org/d128.torrent' })
  })

  it('shows a feed’s own articles, plain text with its line breaks, and marks the feed read', async () => {
    navigate('/rss')
    render(() => <RssPage sub={route().sub} />)
    await screen.findByText('Debian', { selector: '.tn' })
    fireEvent.click(treeItem('Linux\\Debian'))
    expect(treeItem('Linux\\Debian').getAttribute('aria-selected')).toBe('true')
    expect(screen.queryByRole('columnheader', { name: '订阅源' })).toBeNull()
    fireEvent.click(await screen.findByText('Debian 12.7'))
    expect(rssApi.markAsRead).not.toHaveBeenCalled() // already read
    expect(document.querySelector('.rs-desc-text')!.textContent).toBe('Old\nnews')

    fireEvent.click(screen.getByRole('button', { name: /全部标为已读/ }))
    await waitFor(() => expect(rssApi.markAsRead).toHaveBeenCalledWith('Linux\\Debian'))
  })

  it('shows the open article selected and read in a feed’s own list', async () => {
    navigate('/rss')
    render(() => <RssPage sub={route().sub} />)
    await screen.findByText('Debian', { selector: '.tn' })
    fireEvent.click(treeItem('Linux\\Debian'))
    const title = await screen.findByText('Debian 12.8 netinst', { selector: '.rs-at-t' })
    expect(title.closest('.ft-row')!.classList.contains('rs-new')).toBe(true)
    fireEvent.click(title)
    await waitFor(() => expect(within(treeItem('Linux\\Debian')).queryByText('1')).toBeNull())
    // The unread class goes; the selection classes beside it stay.
    const row = screen.getByText('Debian 12.8 netinst', { selector: '.rs-at-t' }).closest('.ft-row')!
    expect(row.classList.contains('sel')).toBe(true)
    expect(row.classList.contains('cur')).toBe(true)
    expect(row.classList.contains('rs-new')).toBe(false)
  })

  it('moves through the tree with the keyboard', async () => {
    navigate('/rss')
    render(() => <RssPage sub={route().sub} />)
    await screen.findByText('Debian', { selector: '.tn' })
    const unread = treeItem('\\unread')
    expect(unread.tabIndex).toBe(0)
    unread.focus()
    fireEvent.keyDown(unread, { key: 'ArrowDown' })
    expect(document.activeElement).toBe(treeItem('Linux'))
    expect(treeItem('Linux').getAttribute('aria-selected')).toBe('true')
    fireEvent.keyDown(treeItem('Linux'), { key: 'ArrowLeft' })
    await waitFor(() => expect(treeItem('Linux').getAttribute('aria-expanded')).toBe('false'))
    expect(document.querySelector('[data-path="Linux\\\\Debian"]')).toBeNull()
  })

  it('renames the selected folder (F2) and keeps it selected', async () => {
    let renamed = false
    vi.mocked(rssApi.items).mockImplementation(async () => {
      const f = feeds()
      if (!renamed) return f
      const { Linux, ...rest } = f
      return { ...rest, Distros: Linux! }
    })
    vi.mocked(rssApi.moveItem).mockImplementation(async () => {
      renamed = true
      return ''
    })
    navigate('/rss')
    render(() => <RssPage sub={route().sub} />)
    await screen.findByText('Debian', { selector: '.tn' })
    fireEvent.click(treeItem('Linux'))
    fireEvent.keyDown(treeItem('Linux'), { key: 'F2' })
    const dialog = await screen.findByRole('dialog', { name: '重命名文件夹' })
    fireEvent.input(within(dialog).getByRole('textbox'), { target: { value: 'Distros' } })
    fireEvent.click(within(dialog).getByRole('button', { name: '确定' }))
    await waitFor(() => expect(rssApi.moveItem).toHaveBeenCalledWith('Linux', 'Distros'))
    await waitFor(() => expect(treeItem('Distros')?.getAttribute('aria-selected')).toBe('true'))
    expect(localStorage.getItem('qbw.rss.node')).toBe('"Distros"')
  })

  it('keeps a refused rename in its dialog, with the server’s reason', async () => {
    vi.mocked(rssApi.moveItem).mockRejectedValueOnce(new ApiError(409, 'Cannot move item'))
    navigate('/rss')
    render(() => <RssPage sub={route().sub} />)
    await screen.findByText('Debian', { selector: '.tn' })
    fireEvent.click(treeItem('Films'))
    fireEvent.keyDown(treeItem('Films'), { key: 'F2' })
    const dialog = await screen.findByRole('dialog', { name: '重命名订阅源' })
    fireEvent.input(within(dialog).getByRole('textbox'), { target: { value: 'Movies' } })
    fireEvent.click(within(dialog).getByRole('button', { name: '确定' }))
    await waitFor(() => expect(dialog.querySelector('.dlg-error')?.textContent).toBe('Cannot move item'))
    expect(screen.getByRole('dialog', { name: '重命名订阅源' })).toBe(dialog)
    expect((within(dialog).getByRole('textbox') as HTMLInputElement).value).toBe('Movies')
    // A second try goes through and closes it.
    fireEvent.click(within(dialog).getByRole('button', { name: '确定' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(rssApi.moveItem).toHaveBeenLastCalledWith('Films', 'Movies')
  })

  it('keeps a refused new folder in its dialog and says a taken name at once', async () => {
    vi.mocked(rssApi.addFolder).mockRejectedValueOnce(new ApiError(409, 'Folder exists'))
    navigate('/rss')
    render(() => <RssPage sub={route().sub} />)
    await screen.findByText('Debian', { selector: '.tn' })
    fireEvent.click(screen.getByRole('button', { name: '新建文件夹' }))
    const dialog = await screen.findByRole('dialog', { name: '新建文件夹' })
    const name = within(dialog).getByRole('textbox') as HTMLInputElement
    fireEvent.input(name, { target: { value: 'Linux' } })
    expect(within(dialog).getByRole('alert').textContent).toBe('此位置已有同名项目')
    expect(name.getAttribute('aria-invalid')).toBe('true')
    expect((within(dialog).getByRole('button', { name: '添加' }) as HTMLButtonElement).disabled).toBe(true)
    fireEvent.input(name, { target: { value: 'News' } })
    fireEvent.click(within(dialog).getByRole('button', { name: '添加' }))
    await waitFor(() => expect(within(dialog).getByRole('alert').textContent).toBe('Folder exists'))
    expect(rssApi.addFolder).toHaveBeenCalledWith('News')
    // Typing again clears the stale refusal (the footer's alert only exists while it has something to say).
    fireEvent.input(name, { target: { value: 'News 2' } })
    expect(within(dialog).queryByRole('alert')).toBeNull()
    fireEvent.click(within(dialog).getByRole('button', { name: '取消' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  })

  it('moves the old pane widths to their new keys', async () => {
    localStorage.setItem('qbw.rss.treeW', '260')
    navigate('/rss')
    render(() => <RssPage sub={route().sub} />)
    await screen.findByText('Debian', { selector: '.tn' })
    expect(document.querySelector<HTMLElement>('.rs-side')!.style.width).toBe('260px')
    expect(localStorage.getItem('qbw.rss.tree.width')).toBe('260')
    expect(localStorage.getItem('qbw.rss.treeW')).toBeNull()
  })

  it('counts the articles shown in the status bar', async () => {
    navigate('/rss')
    render(() => <RssPage sub={route().sub} />)
    await screen.findByText('Debian', { selector: '.tn' })
    const stat = document.querySelector('.rs-stat')!
    await waitFor(() => expect(stat.querySelector('.counted')!.textContent).toBe('共 2 篇文章'))
    expect(stat.querySelector('.counted b')!.textContent).toBe('2')
  })

  it('says when the feeds cannot be loaded, and retries', async () => {
    vi.mocked(rssApi.items).mockRejectedValueOnce(new Error('boom'))
    navigate('/rss')
    render(() => <RssPage sub={route().sub} />)
    const alert = await screen.findByRole('alert')
    expect(alert.textContent).toContain('boom')
    fireEvent.click(within(alert).getByRole('button', { name: '重试' }))
    expect(await screen.findByText('Debian', { selector: '.tn' })).toBeTruthy()
  })
})

describe('phone layout', () => {
  afterEach(() => initViewport(undefined))

  it('shows one pane at a time and goes back up through the address', async () => {
    initViewport(() => ({ matches: true, addEventListener() {}, removeEventListener() {} }) as unknown as MediaQueryList)
    navigate('/rss')
    render(() => <RssPage sub={route().sub} />)
    await screen.findByText('Debian', { selector: '.tn' })
    const body = document.querySelector<HTMLElement>('.rs-feeds .rs-body')!
    expect(body.dataset.pane).toBe('tree')

    fireEvent.click(treeItem('Films'))
    expect(location.hash).toBe('#/rss?pane=list')
    await waitFor(() => expect(body.dataset.pane).toBe('list'))
    fireEvent.click(await screen.findByText('Nosferatu (1922)', { selector: '.rs-at-t' }))
    await waitFor(() => expect(body.dataset.pane).toBe('article'))
    expect(location.hash).toBe('#/rss?pane=article')
    // The magnet link is what 下载 hands over; the reader's own buttons give way to the toolbar's.
    const toolbar = screen.getByRole('toolbar')
    fireEvent.click(within(toolbar).getByRole('button', { name: /下载/ }))
    expect(openAddDialog).toHaveBeenCalledWith({ urls: 'magnet:?xt=urn:btih:abc' })

    fireEvent.click(within(toolbar).getByRole('button', { name: '返回' }))
    await waitFor(() => expect(body.dataset.pane).toBe('list'))
    fireEvent.click(within(screen.getByRole('toolbar')).getByRole('button', { name: '返回' }))
    await waitFor(() => expect(body.dataset.pane).toBe('tree'))
  })
})

describe('phone back arrow', () => {
  afterEach(() => initViewport(undefined))

  it('goes up one level for a double tap, and a reload on the article pane shows the list', async () => {
    initViewport(() => ({ matches: true, addEventListener() {}, removeEventListener() {} }) as unknown as MediaQueryList)
    navigate('/rss')
    const { unmount } = render(() => <RssPage sub={route().sub} />)
    await screen.findByText('Debian', { selector: '.tn' })
    fireEvent.click(treeItem('Films'))
    fireEvent.click(await screen.findByText('Nosferatu (1922)', { selector: '.rs-at-t' }))
    await waitFor(() => expect(location.hash).toBe('#/rss?pane=article'))
    const back = within(screen.getByRole('toolbar')).getByRole('button', { name: '返回' })
    fireEvent.click(back)
    fireEvent.click(back)
    await waitFor(() => expect(location.hash).toBe('#/rss?pane=list'))
    await new Promise((r) => setTimeout(r, 50))
    expect(location.hash).toBe('#/rss?pane=list')
    unmount()

    navigate('/rss', { query: { pane: 'article' } })
    render(() => <RssPage sub={route().sub} />)
    await waitFor(() => expect(location.hash).toBe('#/rss?pane=list'))
    expect(document.querySelector<HTMLElement>('.rs-feeds .rs-body')!.dataset.pane).toBe('list')
  })
})

describe('rules view', () => {
  it('edits a rule, tracks unsaved changes and saves both parameter forms', async () => {
    navigate('/rss/rules')
    render(() => <RssPage sub={route().sub} />)
    const name = await screen.findByRole('heading', { name: 'Debian ISOs' })
    expect(name).toBeTruthy()
    const save = screen.getByRole('button', { name: '保存更改' }) as HTMLButtonElement
    expect(save.disabled).toBe(true)
    // The preview of the saved rule, grouped by feed.
    expect(await screen.findByText('Debian 12.8 netinst')).toBeTruthy()

    const must = screen.getByLabelText('必须包含') as HTMLInputElement
    expect(must.value).toBe('netinst')
    fireEvent.input(must, { target: { value: 'netinst amd64' } })
    expect(save.disabled).toBe(false)
    expect(screen.getAllByText('有未保存的更改').length).toBeGreaterThan(0)

    fireEvent.change(screen.getByLabelText('添加后不开始'), { target: { value: 'yes' } })
    fireEvent.click(save)
    await waitFor(() => expect(rssApi.setRule).toHaveBeenCalled())
    const [ruleName, def] = vi.mocked(rssApi.setRule).mock.calls[0]!
    expect(ruleName).toBe('Debian ISOs')
    expect(def).toMatchObject({ mustContain: 'netinst amd64', addPaused: true, torrentParams: { stopped: true } })
    await waitFor(() => expect(save.disabled).toBe(true))
  })

  it('blocks saving an invalid episode filter', async () => {
    navigate('/rss/rules')
    render(() => <RssPage sub={route().sub} />)
    const ep = (await screen.findByLabelText('剧集过滤器')) as HTMLInputElement
    fireEvent.input(ep, { target: { value: '1x2' } })
    expect(await screen.findByText(/格式无效/)).toBeTruthy()
    expect((screen.getByRole('button', { name: '保存更改' }) as HTMLButtonElement).disabled).toBe(true)
  })

  it('picks tags as chips and adds new ones', async () => {
    navigate('/rss/rules')
    render(() => <RssPage sub={route().sub} />)
    await screen.findByRole('heading', { name: 'Debian ISOs' })
    const group = screen.getByRole('group', { name: '标签' })
    fireEvent.input(within(group).getByRole('textbox', { name: '新标签' }), { target: { value: 'iso, linux' } })
    fireEvent.keyDown(within(group).getByRole('textbox', { name: '新标签' }), { key: 'Enter' })
    expect(within(group).getByRole('button', { name: 'iso' }).getAttribute('aria-pressed')).toBe('true')
    // Unticked, a tag the server does not know yet is gone again.
    fireEvent.click(within(group).getByRole('button', { name: 'linux' }))
    expect(within(group).queryByRole('button', { name: 'linux' })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: '保存更改' }))
    await waitFor(() => expect(rssApi.setRule).toHaveBeenCalled())
    expect(vi.mocked(rssApi.setRule).mock.calls[0]![1]).toMatchObject({ torrentParams: { tags: ['iso'] } })
  })

  it('keeps a refused new rule in its dialog', async () => {
    vi.mocked(rssApi.setRule).mockRejectedValueOnce(new ApiError(400, 'Invalid rule name'))
    navigate('/rss/rules')
    render(() => <RssPage sub={route().sub} />)
    await screen.findByRole('heading', { name: 'Debian ISOs' })
    fireEvent.click(screen.getByRole('button', { name: '新建规则' }))
    const dialog = await screen.findByRole('dialog', { name: '新建规则' })
    fireEvent.input(within(dialog).getByRole('textbox'), { target: { value: 'Ubuntu' } })
    fireEvent.click(within(dialog).getByRole('button', { name: '确定' }))
    await waitFor(() => expect(dialog.querySelector('.dlg-error')?.textContent).toBe('Invalid rule name'))
    fireEvent.click(within(dialog).getByRole('button', { name: '确定' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(await screen.findByRole('heading', { name: 'Ubuntu' })).toBeTruthy()
  })

  it('says when the rules cannot be loaded, and retries', async () => {
    vi.mocked(rssApi.rules).mockRejectedValueOnce(new ApiError(0, ''))
    navigate('/rss/rules')
    render(() => <RssPage sub={route().sub} />)
    const alert = await screen.findByRole('alert')
    expect(alert.textContent).toContain('无法加载下载规则')
    expect(alert.textContent).toContain('无法连接到 qBittorrent')
    fireEvent.click(within(alert).getByRole('button', { name: '重试' }))
    expect(await screen.findByRole('heading', { name: 'Debian ISOs' })).toBeTruthy()
  })

  it('turns a rule on or off at once', async () => {
    navigate('/rss/rules')
    render(() => <RssPage sub={route().sub} />)
    const box = (await screen.findByLabelText('启用规则“Old films”')) as HTMLInputElement
    expect(box.checked).toBe(false)
    fireEvent.click(box)
    await waitFor(() => expect(rssApi.setRule).toHaveBeenCalledWith('Old films', expect.objectContaining({ enabled: true, mustContain: 'film' })))
    expect(box.checked).toBe(true)
  })
})

describe('rules on a phone', () => {
  afterEach(() => initViewport(undefined))

  it('keeps unsaved edits between the panes without asking, and asks before leaving the view', async () => {
    initViewport(() => ({ matches: true, addEventListener() {}, removeEventListener() {} }) as unknown as MediaQueryList)
    navigate('/rss/rules')
    render(() => <RssPage sub={route().sub} />)
    fireEvent.click(await screen.findByRole('button', { name: 'Debian ISOs' }))
    await waitFor(() => expect(location.hash).toBe('#/rss/rules?pane=edit'))
    const must = (await screen.findByLabelText('必须包含')) as HTMLInputElement
    fireEvent.input(must, { target: { value: 'changed' } })

    fireEvent.click(within(screen.getByRole('toolbar')).getByRole('button', { name: '返回' }))
    await waitFor(() => expect(location.hash).toBe('#/rss/rules'))
    expect(screen.queryByRole('dialog')).toBeNull()
    fireEvent.click(await screen.findByRole('button', { name: /^Debian ISOs/ }))
    expect(((await screen.findByLabelText('必须包含')) as HTMLInputElement).value).toBe('changed')

    fireEvent.click(screen.getByRole('tab', { name: /订阅/ }))
    const dialog = await screen.findByRole('dialog', { name: '放弃未保存的更改？' })
    fireEvent.click(within(dialog).getByRole('button', { name: '取消' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(route().sub).toBe('rules')
  })
})

describe('processing switched off', () => {
  it('offers to turn RSS processing on', async () => {
    vi.mocked(appApi.preferences).mockResolvedValueOnce({ rss_processing_enabled: false, rss_auto_downloading_enabled: true })
    await loadQbPrefs(true)
    navigate('/rss')
    render(() => <RssPage sub={route().sub} />)
    const bar = await screen.findByText(/RSS 处理已关闭/)
    fireEvent.click(within(bar.closest('.infobar') as HTMLElement).getByRole('button', { name: '启用' }))
    await waitFor(() => expect(appApi.setPreferences).toHaveBeenCalledWith({ rss_processing_enabled: true }))
    await waitFor(() => expect(screen.queryByText(/RSS 处理已关闭/)).toBeNull())
  })
})
