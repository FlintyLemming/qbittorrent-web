import { cleanup, fireEvent, render, screen, waitFor, within } from '@solidjs/testing-library'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ApiError } from '~/api/http'
import type { SearchPlugin, SearchResults } from '~/api/types'

const search = vi.hoisted(() => ({
  start: vi.fn(),
  stop: vi.fn(),
  remove: vi.fn(),
  results: vi.fn(),
  plugins: vi.fn(),
  installPlugin: vi.fn(),
  uninstallPlugin: vi.fn(),
  enablePlugin: vi.fn(),
  updatePlugins: vi.fn(),
}))
const actions = vi.hoisted(() => ({ openAddDialog: vi.fn() }))
vi.mock('~/api', () => ({ search }))
vi.mock('~/pages/torrents/actions', () => actions)

const { default: SearchPage } = await import('~/pages/search/SearchPage')
const { resetJobs } = await import('~/pages/search/jobs')
const { closeMenu } = await import('~/ui/Menu')

const tpb: SearchPlugin = {
  enabled: true,
  fullName: 'Linux Tracker',
  name: 'linuxtracker',
  supportedCategories: [
    { id: 'all', name: 'All categories' },
    { id: 'software', name: 'Software' },
  ],
  url: 'https://linuxtracker.example',
  version: '1.2',
}
const off: SearchPlugin = { ...tpb, enabled: false, fullName: 'Archive', name: 'archive', url: 'javascript:alert(1)', version: '2.0' }

const done: SearchResults = {
  status: 'Stopped',
  total: 2,
  results: [
    {
      descrLink: 'https://linuxtracker.example/t/1',
      fileName: 'Ubuntu 24.04 ISO',
      fileSize: 6 * 1024 ** 3,
      fileUrl: 'magnet:?xt=urn:btih:aaa',
      nbLeechers: 3,
      nbSeeders: 120,
      siteUrl: 'https://linuxtracker.example',
      engineName: 'linuxtracker',
    },
    {
      descrLink: 'javascript:alert(1)',
      fileName: 'Evil result',
      fileSize: -1,
      fileUrl: 'https://linuxtracker.example/evil.torrent',
      nbLeechers: -1,
      nbSeeders: -1,
      siteUrl: 'https://linuxtracker.example',
    },
  ],
}

/** search/results from `offset` on, as the server answers. */
const serve = (all: SearchResults) => (_id: number, offset = 0) => Promise.resolve({ ...all, results: all.results.slice(offset) })

beforeEach(() => {
  vi.resetAllMocks()
  localStorage.clear()
  search.plugins.mockResolvedValue([tpb, off])
  search.stop.mockResolvedValue('')
  search.remove.mockResolvedValue('')
})
afterEach(() => {
  closeMenu()
  cleanup()
  resetJobs()
  history.replaceState(null, '', '#/search')
})

/** The status bar's counts (ui/Feedback Counted: the numbers are in their own elements). */
const counts = () => [...document.querySelectorAll('.sr-stat .counted')].map((x) => x.textContent)

const typeAndSearch = async (q: string) => {
  const box = await screen.findByRole('searchbox', { name: '搜索关键词' })
  fireEvent.input(box, { target: { value: q } })
  fireEvent.click(screen.getByRole('button', { name: '搜索' }))
}

describe('SearchPage', () => {
  it('searches, shows the results with safe links, and downloads on double-click', async () => {
    search.start.mockResolvedValue({ id: 5 })
    search.results.mockImplementation(serve(done))
    render(() => <SearchPage sub="" />)
    expect(await screen.findByText('输入关键词，开始搜索')).toBeTruthy()

    await typeAndSearch('ubuntu')
    await waitFor(() => expect(search.start).toHaveBeenCalledWith('ubuntu', 'enabled', 'all'))

    const link = await screen.findByRole('link', { name: 'Ubuntu 24.04 ISO' })
    expect(link.getAttribute('href')).toBe('https://linuxtracker.example/t/1')
    expect(link.getAttribute('target')).toBe('_blank')
    expect(link.getAttribute('rel')).toBe('noopener noreferrer')
    // A plugin's javascript: link never becomes an href.
    const evil = screen.getByText('Evil result')
    expect(evil.closest('a')).toBeNull()
    // The engine column names the plugin; unknown counts read as a dash.
    expect(screen.getAllByText('Linux Tracker').length).toBeGreaterThan(0)
    expect(within(screen.getByRole('tablist', { name: '搜索任务' })).getByRole('tab', { selected: true }).textContent).toContain('ubuntu')
    expect(screen.getByText('搜索已完成')).toBeTruthy()

    fireEvent.dblClick(evil.closest('.ft-row')!)
    expect(actions.openAddDialog).toHaveBeenCalledWith({ urls: 'https://linuxtracker.example/evil.torrent' })
  })

  it('counts results and the selection, and names the keys of the context menu', async () => {
    search.start.mockResolvedValue({ id: 7 })
    search.results.mockImplementation(serve(done))
    render(() => <SearchPage sub="" />)
    await typeAndSearch('ubuntu')
    const row = (await screen.findByText('Evil result')).closest('.ft-row')!
    expect(counts()).toEqual(['共 2 条结果'])
    fireEvent.click(row)
    expect(counts()).toEqual(['共 2 条结果', '已选择 1 项'])
    fireEvent.contextMenu(row)
    const menu = await screen.findByRole('menu', { name: 'Evil result' })
    const key = (label: string) =>
      [...menu.querySelectorAll('.menu-item')].find((x) => x.querySelector('.menu-label')?.textContent === label)?.querySelector('.menu-key')?.textContent
    expect(key('下载')).toBe('Enter')
    expect(key('复制下载链接')).toMatch(/^(⌘C|Ctrl\+C)$/)
  })

  it('filters by name and by seeders', async () => {
    search.start.mockResolvedValue({ id: 6 })
    search.results.mockImplementation(serve(done))
    render(() => <SearchPage sub="" />)
    await typeAndSearch('linux')
    await screen.findByText('Evil result')
    fireEvent.input(screen.getByRole('searchbox', { name: '筛选结果' }), { target: { value: 'ubuntu' } })
    await waitFor(() => expect(screen.queryByText('Evil result')).toBeNull())
    expect(counts()).toEqual(['显示 1 / 2 条结果'])
    fireEvent.input(screen.getByRole('searchbox', { name: '筛选结果' }), { target: { value: '' } })
    fireEvent.click(screen.getByRole('button', { name: '按大小和做种数筛选' }))
    fireEvent.input(screen.getByRole('textbox', { name: '最少做种数' }), { target: { value: '200' } })
    expect(await screen.findByText('没有符合筛选条件的结果')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: '清除筛选' }))
    expect(await screen.findByText('Evil result')).toBeTruthy()
  })

  it('explains a 409 from a server without Python', async () => {
    search.start.mockRejectedValue(new ApiError(409, 'Python must be installed to use the Search Engine.'))
    render(() => <SearchPage sub="" />)
    await typeAndSearch('anything')
    const alert = await screen.findByRole('alert')
    expect(alert.textContent).toContain('Python must be installed')
    expect(alert.textContent).toContain('需要在运行 qBittorrent 的服务器上安装 Python 3')
  })

  it('explains the other 409: too many searches at once (some may run in another browser tab)', async () => {
    search.start.mockRejectedValue(new ApiError(409, 'Unable to create more than 5 concurrent searches.'))
    render(() => <SearchPage sub="" />)
    await typeAndSearch('anything')
    const alert = await screen.findByRole('alert')
    expect(alert.textContent).toContain('Unable to create more than 5 concurrent searches.')
    expect(alert.textContent).toContain('同时进行的搜索数量已达上限')
    expect(alert.textContent).not.toContain('Python 3')
  })

  it('closes a tab: stops and deletes the job on the server', async () => {
    search.start.mockResolvedValue({ id: 9 })
    search.results.mockResolvedValue({ status: 'Running', total: 0, results: [] })
    render(() => <SearchPage sub="" />)
    await typeAndSearch('debian')
    fireEvent.click(await screen.findByRole('button', { name: '关闭“debian”' }))
    await waitFor(() => expect(search.remove).toHaveBeenCalledWith(9))
    expect(search.stop).toHaveBeenCalledWith(9)
    expect(screen.queryByRole('tablist', { name: '搜索任务' })).toBeNull()
  })
})

describe('search tabs', () => {
  it('moves between tabs with the arrow keys and closes one with Delete', async () => {
    search.start.mockResolvedValueOnce({ id: 31 }).mockResolvedValueOnce({ id: 32 })
    search.results.mockResolvedValue({ status: 'Running', total: 0, results: [] })
    render(() => <SearchPage sub="" />)
    await typeAndSearch('first')
    await screen.findByRole('tab', { name: /^first/ })
    await typeAndSearch('second')
    const strip = await screen.findByRole('tablist', { name: '搜索任务' })
    await waitFor(() => expect(within(strip).getAllByRole('tab')).toHaveLength(2))
    const second = within(strip).getByRole('tab', { selected: true })
    expect(second.textContent).toContain('second')
    fireEvent.keyDown(second, { key: 'ArrowLeft' })
    await waitFor(() => expect(within(strip).getByRole('tab', { selected: true }).textContent).toContain('first'))
    const first = within(strip).getByRole('tab', { selected: true })
    await waitFor(() => expect(document.activeElement).toBe(first))
    fireEvent.keyDown(first, { key: 'Delete' })
    await waitFor(() => expect(search.remove).toHaveBeenCalledWith(31))
    expect(within(strip).getAllByRole('tab').map((x) => x.textContent)).toEqual([expect.stringContaining('second')])
    await waitFor(() => expect(document.activeElement?.textContent).toContain('second'))
  })
})

describe('views', () => {
  it('switches between the searches and the plugins with the page\'s tab strip', async () => {
    render(() => <SearchPage sub="" />)
    const strip = screen.getByRole('tablist', { name: '搜索视图' })
    const tabs = within(strip).getAllByRole('tab')
    expect(tabs.map((x) => x.textContent)).toEqual(['搜索', '搜索插件'])
    expect(tabs[0]!.getAttribute('aria-selected')).toBe('true')
    fireEvent.click(tabs[1]!)
    await waitFor(() => expect(location.hash).toBe('#/search/plugins'))
  })

  it('marks the plugins tab on #/search/plugins', () => {
    render(() => <SearchPage sub="plugins" />)
    const strip = screen.getByRole('tablist', { name: '搜索视图' })
    expect(within(strip).getByRole('tab', { selected: true }).textContent).toBe('搜索插件')
  })

  it('shows the open view as the panel its tab controls', () => {
    for (const [sub, name] of [['', '搜索'], ['plugins', '搜索插件']] as const) {
      render(() => <SearchPage sub={sub} />)
      const tab = within(screen.getByRole('tablist', { name: '搜索视图' })).getByRole('tab', { selected: true })
      const panel = screen.getByRole('tabpanel', { name })
      expect(tab.getAttribute('aria-controls')).toBe(panel.id)
      cleanup()
    }
  })
})

describe('plugins view', () => {
  it('lists plugins with a switch, and only safe links', async () => {
    search.enablePlugin.mockResolvedValue('')
    render(() => <SearchPage sub="plugins" />)
    await waitFor(() => expect(search.plugins).toHaveBeenCalled())
    await screen.findByRole('switch', { name: '启用“Archive”' })
    await new Promise((r) => setTimeout(r, 0)) // the list loaded on arrival replaces the one an earlier test left
    const sw = screen.getByRole('switch', { name: '启用“Archive”' })
    expect((sw as HTMLInputElement).checked).toBe(false)
    expect(screen.getByRole('link', { name: 'https://linuxtracker.example' }).getAttribute('rel')).toBe('noopener noreferrer')
    expect(screen.getByText('javascript:alert(1)').closest('a')).toBeNull()
    fireEvent.click(sw)
    await waitFor(() => expect(search.enablePlugin).toHaveBeenCalledWith(['archive'], true))
    expect(counts()).toEqual(['共 2 个插件，2 个已启用'])
  })

  it('explains an empty list and links the unofficial plugin list', async () => {
    search.plugins.mockResolvedValue([])
    render(() => <SearchPage sub="plugins" />)
    expect(await screen.findByText('尚未安装搜索插件')).toBeTruthy()
    const list = screen.getByRole('link', { name: '非官方插件列表' })
    expect(list.getAttribute('href')).toBe('https://github.com/qbittorrent/search-plugins/wiki/Unofficial-search-plugins')
    expect(list.getAttribute('target')).toBe('_blank')
    expect(list.getAttribute('rel')).toBe('noopener noreferrer')
  })

  // Before the install that works: its watch of the list (module state) keeps 安装插件 disabled for a while.
  it('keeps the install dialog open with the server\'s refusal', async () => {
    search.installPlugin.mockRejectedValue(new ApiError(409, 'Python must be installed to use the Search Engine.'))
    render(() => <SearchPage sub="plugins" />)
    await screen.findByText('Linux Tracker')
    fireEvent.click(screen.getByRole('button', { name: '安装插件' }))
    const dlg = await screen.findByRole('dialog')
    const area = within(dlg).getByRole('textbox', { name: '插件链接或服务器上的文件路径，每行一个' })
    fireEvent.input(area, { target: { value: 'https://a.example/one.py' } })
    fireEvent.click(within(dlg).getByRole('button', { name: '安装' }))
    await waitFor(() => expect(within(dlg).getByRole('alert').textContent).toContain('Python must be installed'))
    expect(screen.getByRole('dialog')).toBe(dlg)
    expect((area as HTMLTextAreaElement).value).toBe('https://a.example/one.py')
    expect(area.getAttribute('aria-invalid')).toBe('true')
    fireEvent.click(within(dlg).getByRole('button', { name: '取消' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  })

  it('installs from links typed in the dialog', async () => {
    search.installPlugin.mockResolvedValue('')
    render(() => <SearchPage sub="plugins" />)
    await screen.findByText('Linux Tracker')
    fireEvent.click(screen.getByRole('button', { name: '安装插件' }))
    const area = await screen.findByRole('textbox', { name: '插件链接或服务器上的文件路径，每行一个' })
    fireEvent.input(area, { target: { value: 'oops' } })
    fireEvent.click(screen.getByRole('button', { name: '安装' }))
    expect((await screen.findByRole('alert')).textContent).toContain('oops')
    fireEvent.input(area, { target: { value: 'https://a.example/one.py\n\nhttps://a.example/two.py' } })
    fireEvent.click(screen.getByRole('button', { name: '安装' }))
    await waitFor(() => expect(search.installPlugin).toHaveBeenCalledWith(['https://a.example/one.py', 'https://a.example/two.py']))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  })


  it('uninstalls the selected plugin after asking', async () => {
    search.uninstallPlugin.mockResolvedValue('')
    render(() => <SearchPage sub="plugins" />)
    await waitFor(() => expect(search.plugins).toHaveBeenCalled())
    await screen.findByText('Archive')
    await new Promise((r) => setTimeout(r, 0)) // the list loaded on arrival replaces the one an earlier test left
    const toolbar = screen.getByRole('toolbar', { name: '搜索插件工具栏' })
    expect((within(toolbar).getByRole('button', { name: '卸载' }) as HTMLButtonElement).disabled).toBe(true)
    fireEvent.click(screen.getByText('Archive').closest('.ft-row')!)
    fireEvent.click(within(toolbar).getByRole('button', { name: '卸载' }))
    const dlg = await screen.findByRole('dialog')
    expect(dlg.textContent).toContain('确定要卸载“Archive”吗？')
    search.plugins.mockResolvedValue([tpb])
    fireEvent.click(within(dlg).getByRole('button', { name: '卸载' }))
    await waitFor(() => expect(search.uninstallPlugin).toHaveBeenCalledWith(['archive']))
    await waitFor(() => expect(screen.queryByText('Archive')).toBeNull())
    expect(counts()).toEqual(['共 1 个插件，1 个已启用'])
  })
})
