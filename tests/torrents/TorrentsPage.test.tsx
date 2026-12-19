import { cleanup, fireEvent, render, screen, within } from '@solidjs/testing-library'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { MainData } from '~/api/types'
import { setApiVersion } from '~/api/version'
import * as copytext from '~/lib/copytext'
import * as actions from '~/pages/torrents/actions'
import { DEFAULT_FILTERS } from '~/pages/torrents/filters'
import { filters, setFilters, setSort } from '~/pages/torrents/prefs'
import TorrentsPage from '~/pages/torrents/TorrentsPage'
import * as syncModule from '~/state/sync'
import { initViewport } from '~/state/viewport'

// A live store the test drives with maindata answers, as the real poller would.
vi.mock('~/state/sync', async () => {
  const actual = await vi.importActual<typeof import('~/state/sync')>('~/state/sync')
  const { createStore, produce } = await import('solid-js/store')
  const { createMemo, createRoot, createSignal } = await import('solid-js')
  const [state, setState] = createStore(actual.emptySyncState())
  const list = createRoot(() => createMemo(() => Object.values(state.torrents)))
  const { ApiError } = await import('~/api/http')
  const [lastError, setLastError] = createSignal<InstanceType<typeof ApiError> | null>(null)
  return {
    ...actual,
    sync: state,
    torrentList: list,
    lastError,
    syncNow: vi.fn(async () => {}),
    __apply: (d: MainData) => setState(produce((s) => actual.mergeMainData(s, d))),
    __reset: () => {
      setState(actual.emptySyncState())
      setLastError(null)
    },
    __fail: (status: number, msg: string) => setLastError(new ApiError(status, msg)),
  }
})

vi.mock('~/pages/torrents/actions', () => ({
  openAddDialog: vi.fn(async () => {}),
  confirmDelete: vi.fn(async () => {}),
  startTorrents: vi.fn(async () => {}),
  stopTorrents: vi.fn(async () => {}),
  torrentMenu: vi.fn(() => []),
  openCategoryDialog: vi.fn(async () => {}),
  confirmRemoveCategories: vi.fn(async () => {}),
  openCreateTagDialog: vi.fn(async () => {}),
  confirmDeleteTags: vi.fn(async () => {}),
  openGlobalLimitDialog: vi.fn(async () => {}),
  toggleAltSpeed: vi.fn(async () => {}),
}))

const qb = vi.hoisted(() => ({ prefs: {} as Record<string, unknown> }))
vi.mock('~/state/qbprefs', async () => {
  const actual = await vi.importActual<typeof import('~/state/qbprefs')>('~/state/qbprefs')
  return { ...actual, pref: <T,>(key: string, fallback: T): T => (key in qb.prefs ? (qb.prefs[key] as T) : fallback) }
})

vi.mock('~/lib/copytext', () => ({ copyText: vi.fn(async () => true) }))

vi.mock('~/pages/torrents/details/DetailsPanel', () => ({
  DetailsPanel: (p: { hash: string }) => <div data-testid="details">{p.hash}</div>,
}))

const driver = syncModule as unknown as { __apply: (d: MainData) => void; __reset: () => void; __fail: (status: number, msg: string) => void }

let rid = 0
const apply = (d: Omit<MainData, 'rid'>) => driver.__apply({ rid: ++rid, ...d })

function seed() {
  apply({
    full_update: true,
    torrents: {
      aa: { name: 'Ubuntu ISO', state: 'downloading', added_on: 3, size: 1024, progress: 0.5, dlspeed: 2048, category: 'Linux', tags: 'iso' },
      bb: { name: 'Debian netinst', state: 'pausedDL', added_on: 2, size: 2048, progress: 0.1, category: 'Linux', tags: '' },
      cc: { name: 'Big Buck Bunny', state: 'uploading', added_on: 1, size: 4096, progress: 1, upspeed: 10 },
    },
    categories: { Linux: { name: 'Linux', savePath: '/dl/linux' }, Empty: { name: 'Empty', savePath: '' } },
    tags: ['iso'],
    server_state: { connection_status: 'connected', dht_nodes: 321, free_space_on_disk: 10 * 1024 ** 3 },
  })
}

const grid = () => screen.getByRole('grid', { name: '种子列表' })
const rowNames = () => within(grid()).queryAllByRole('row').slice(1).map((r) => r.querySelector('.tp-name')?.textContent)
const row = (name: string) => within(grid()).getByText(name).closest('[role="row"]') as HTMLElement
const side = () => screen.getByRole('navigation', { name: '筛选' })

beforeEach(() => {
  qb.prefs = {}
  localStorage.clear()
  setFilters({ ...DEFAULT_FILTERS })
  setSort({ col: 'added_on', desc: true })
  driver.__reset()
  vi.clearAllMocks()
})
afterEach(cleanup)

describe('TorrentsPage', () => {
  it('waits for the first snapshot, then lists torrents newest first', () => {
    render(() => <TorrentsPage />)
    expect(screen.getByText('正在连接 qBittorrent…')).toBeTruthy()
    seed()
    expect(rowNames()).toEqual(['Ubuntu ISO', 'Debian netinst', 'Big Buck Bunny'])
    expect(screen.getByText('DHT：321 节点')).toBeTruthy()
    expect(screen.getByText('已连接')).toBeTruthy()
  })

  it('sorts by a header click, keeping rows in step with live changes', () => {
    render(() => <TorrentsPage />)
    seed()
    fireEvent.click(within(grid()).getByRole('button', { name: '名称' }))
    expect(rowNames()).toEqual(['Big Buck Bunny', 'Debian netinst', 'Ubuntu ISO'])
    apply({ torrents: { cc: { name: 'Zebra' } } })
    expect(rowNames()).toEqual(['Debian netinst', 'Ubuntu ISO', 'Zebra'])
  })

  it('updates a changed cell in place: the row and its other cells stay the same nodes', () => {
    render(() => <TorrentsPage />)
    seed()
    const r = row('Ubuntu ISO')
    const name = r.querySelector('.tp-name')!
    const speed = () => [...r.querySelectorAll('[role="gridcell"]')].map((c) => c.textContent).find((x) => x?.includes('/s'))
    expect(speed()).toBe('2.0 KiB/s')
    apply({ torrents: { aa: { dlspeed: 4096, progress: 0.75 } } })
    expect(row('Ubuntu ISO')).toBe(r)
    expect(r.querySelector('.tp-name')).toBe(name)
    expect(speed()).toBe('4.0 KiB/s')
    expect(r.textContent).toContain('75.0%')
  })

  it('counts and filters by status, category and name', () => {
    render(() => <TorrentsPage />)
    seed()
    const seeding = within(side()).getByRole('button', { name: /做种中\s*1/ })
    fireEvent.click(seeding)
    expect(seeding.getAttribute('aria-pressed')).toBe('true')
    expect(rowNames()).toEqual(['Big Buck Bunny'])
    expect(screen.getByText(/显示/).textContent).toContain('1')

    fireEvent.click(within(side()).getAllByRole('button', { name: /^全部/ })[0]!)
    fireEvent.click(within(side()).getByRole('button', { name: /Linux\s*2/ }))
    expect(rowNames()).toEqual(['Ubuntu ISO', 'Debian netinst'])

    fireEvent.input(screen.getByRole('searchbox', { name: '筛选种子名称' }), { target: { value: 'deb' } })
    expect(rowNames()).toEqual(['Debian netinst'])
  })

  it('offers to clear filters when nothing matches, and to add when there is nothing', () => {
    render(() => <TorrentsPage />)
    apply({ full_update: true, torrents: {} })
    fireEvent.click(screen.getByRole('button', { name: '添加种子' }))
    expect(actions.openAddDialog).toHaveBeenCalled()

    seed()
    fireEvent.input(screen.getByRole('searchbox', { name: '筛选种子名称' }), { target: { value: 'nothing like it' } })
    expect(screen.getByText('没有符合筛选条件的种子')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: '清除筛选' }))
    expect(rowNames()).toHaveLength(3)
  })

  it('selects with clicks and keys and runs the toolbar on the selection', () => {
    render(() => <TorrentsPage />)
    seed()
    const start = screen.getByRole('button', { name: '开始' }) as HTMLButtonElement
    expect(start.disabled).toBe(true)

    fireEvent.click(row('Debian netinst'))
    expect(row('Debian netinst').getAttribute('aria-selected')).toBe('true')
    expect(start.disabled).toBe(false)
    fireEvent.click(start)
    expect(actions.startTorrents).toHaveBeenCalledWith(['bb'])

    fireEvent.click(row('Ubuntu ISO'), { ctrlKey: true })
    expect(screen.getByText(/已选择/).textContent).toContain('2')

    fireEvent.keyDown(grid(), { key: 'Delete' })
    expect(actions.confirmDelete).toHaveBeenCalledWith(['aa', 'bb'])

    fireEvent.keyDown(grid(), { key: 'a', ctrlKey: true })
    expect(screen.getByText(/已选择/).textContent).toContain('3')
    fireEvent.keyDown(grid(), { key: 'Escape' })
    expect(screen.queryByText(/已选择/)).toBeNull()
  })

  it('opens the selection menu on right-click, falling back to the basic actions', () => {
    render(() => <TorrentsPage />)
    seed()
    fireEvent.contextMenu(row('Big Buck Bunny'))
    expect(actions.torrentMenu).toHaveBeenCalledWith(['cc'])
    const menu = screen.getByRole('menu')
    fireEvent.click(within(menu).getByRole('menuitem', { name: '停止' }))
    expect(actions.stopTorrents).toHaveBeenCalledWith(['cc'])
  })

  it('drops a removed torrent from the selection and moves the details to the nearest row', () => {
    render(() => <TorrentsPage />)
    seed()
    expect(screen.getByText('选择一个种子以查看详情')).toBeTruthy()
    fireEvent.click(row('Ubuntu ISO'))
    expect(screen.getByTestId('details').textContent).toBe('aa')
    apply({ torrents_removed: ['aa'] })
    expect(rowNames()).toEqual(['Debian netinst', 'Big Buck Bunny'])
    expect(screen.queryByText(/已选择/)).toBeNull()
    // The cursor moved on to the nearest row, unselected; the details follow it rather than going blank.
    expect(screen.getByTestId('details').textContent).toBe('bb')
    fireEvent.keyDown(grid(), { key: ' ' })
    expect(row('Debian netinst').getAttribute('aria-selected')).toBe('true')
    expect(screen.getByTestId('details').textContent).toBe('bb')
    fireEvent.dblClick(row('Big Buck Bunny'))
    expect(screen.getByTestId('details').textContent).toBe('cc')
  })

  it('keeps the details on the last torrent when the selection is cleared, and follows a filter change', () => {
    render(() => <TorrentsPage />)
    seed()
    fireEvent.click(row('Debian netinst'))
    fireEvent.keyDown(grid(), { key: 'Escape' })
    expect(screen.queryByText(/已选择/)).toBeNull()
    expect(screen.getByTestId('details').textContent).toBe('bb')
    // Filtered away: the cursor's new row (the nearest survivor) takes over.
    fireEvent.click(within(side()).getByRole('button', { name: /做种中\s*1/ }))
    expect(rowNames()).toEqual(['Big Buck Bunny'])
    expect(screen.getByTestId('details').textContent).toBe('cc')
    // Nothing on screen: the last one stays rather than an empty panel.
    fireEvent.input(screen.getByRole('searchbox', { name: '筛选种子名称' }), { target: { value: 'nothing like it' } })
    expect(screen.getByTestId('details').textContent).toBe('cc')
    // Deleted while filtered out: nothing left to show.
    apply({ torrents_removed: ['cc'] })
    expect(screen.queryByTestId('details')).toBeNull()
  })

  it('selects every row from the header box, which shows a partial selection', () => {
    render(() => <TorrentsPage />)
    seed()
    const all = within(grid()).getByRole('checkbox', { name: '全选' }) as HTMLInputElement
    expect(all.checked).toBe(false)
    expect(all.indeterminate).toBe(false)
    fireEvent.click(row('Debian netinst'))
    expect(all.indeterminate).toBe(true)
    fireEvent.click(all)
    expect(screen.getByText(/已选择/).textContent).toContain('3')
    expect(all.checked).toBe(true)
    expect(all.indeterminate).toBe(false)
    expect(all.getAttribute('aria-label')).toBe('取消全选')
    fireEvent.click(all)
    expect(screen.queryByText(/已选择/)).toBeNull()
    expect(all.checked).toBe(false)
    // The header box is the column's header: clicking it does not sort.
    expect(rowNames()).toEqual(['Ubuntu ISO', 'Debian netinst', 'Big Buck Bunny'])
    expect(grid().getAttribute('aria-multiselectable')).toBe('true')
  })

  it('adds through the split button and its menu', () => {
    render(() => <TorrentsPage />)
    seed()
    fireEvent.click(screen.getByRole('button', { name: '添加' }))
    expect(actions.openAddDialog).toHaveBeenLastCalledWith(undefined)
    fireEvent.click(screen.getByRole('button', { name: '更多添加方式' }))
    fireEvent.click(within(screen.getByRole('menu')).getByRole('menuitem', { name: '添加种子链接…' }))
    expect(actions.openAddDialog).toHaveBeenLastCalledWith({ urls: '' })
  })

  it('switches columns from the chooser, which stays open, and restores the defaults', async () => {
    render(() => <TorrentsPage />)
    seed()
    const header = () => within(grid()).getAllByRole('columnheader').map((h) => h.textContent)
    expect(header()).not.toContain('总大小')
    fireEvent.click(screen.getByRole('button', { name: '显示的列' }))
    fireEvent.click(within(screen.getByRole('menu')).getByRole('menuitemcheckbox', { name: '总大小' }))
    expect(header()).toContain('总大小')
    // It opens again for the next tick.
    const again = await screen.findByRole('menu')
    expect(within(again).getByRole('menuitemcheckbox', { name: '总大小' }).getAttribute('aria-checked')).toBe('true')
    fireEvent.click(within(again).getByRole('menuitem', { name: '恢复默认' }))
    expect(header()).not.toContain('总大小')
  })

  it('opens the global limits and switches the alternative speeds from the status bar', () => {
    render(() => <TorrentsPage />)
    seed()
    const bar = screen.getByRole('group', { name: '状态栏' })
    fireEvent.click(within(bar).getByRole('button', { name: /^下载速度/ }))
    expect(actions.openGlobalLimitDialog).toHaveBeenCalledWith('dl')
    fireEvent.click(within(bar).getByRole('button', { name: /^上传速度/ }))
    expect(actions.openGlobalLimitDialog).toHaveBeenCalledWith('ul')
    const turtle = within(bar).getByRole('button', { name: /备用速度限制/ })
    expect(turtle.getAttribute('aria-pressed')).toBe('false')
    fireEvent.click(turtle)
    expect(actions.toggleAltSpeed).toHaveBeenCalled()
    apply({ server_state: { use_alt_speed_limits: true } })
    expect(turtle.getAttribute('aria-pressed')).toBe('true')
  })

  it('shows the connection state, and a failing refresh with a retry', () => {
    render(() => <TorrentsPage />)
    seed()
    apply({ server_state: { connection_status: 'firewalled' } })
    expect(screen.getByText('受防火墙限制')).toBeTruthy()
    driver.__fail(0, 'Failed to fetch')
    expect(screen.getByText('无法连接到 qBittorrent，正在重试…')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: '立即重试' }))
    expect(syncModule.syncNow).toHaveBeenCalled()
    driver.__fail(500, 'Internal error')
    expect(screen.getByText('刷新失败：请求失败（HTTP 500）')).toBeTruthy()
    driver.__fail(409, 'Conflict here')
    expect(screen.getByText('刷新失败：Conflict here')).toBeTruthy()
  })

  it('tints the connection dot by state', () => {
    render(() => <TorrentsPage />)
    seed()
    const dot = () => screen.getByRole('group', { name: '状态栏' }).querySelector('.tp-conn .dot')!
    expect(dot().className).toBe('dot')
    apply({ server_state: { connection_status: 'firewalled' } })
    expect(dot().classList.contains('warn')).toBe(true)
    apply({ server_state: { connection_status: 'disconnected' } })
    expect(dot().classList.contains('danger')).toBe(true)
  })

  it('shows the external IP when qBittorrent is set to', () => {
    render(() => <TorrentsPage />)
    seed()
    apply({ server_state: { last_external_address_v4: '203.0.113.42', last_external_address_v6: '2001:db8::42' } })
    expect(screen.queryByText(/外部 IP/)).toBeNull()
    cleanup()
    qb.prefs = { status_bar_external_ip: true }
    render(() => <TorrentsPage />)
    expect(screen.getByText('外部 IP：203.0.113.42 / 2001:db8::42')).toBeTruthy()
    apply({ server_state: { last_external_address_v6: '' } })
    expect(screen.getByText('外部 IP：203.0.113.42')).toBeTruthy()
    apply({ server_state: { last_external_address_v4: '' } })
    expect(screen.queryByText(/外部 IP/)).toBeNull()
  })

  it('copies the selected names with Ctrl+C and renames one with F2', async () => {
    const rename = vi.fn()
    vi.mocked(actions.torrentMenu).mockImplementation((hashes: string[]) => [
      { id: 'rename', label: '重命名…', disabled: hashes.length !== 1, onSelect: rename },
      { id: 'copy_name', label: '复制名称', onSelect: () => {} },
    ])
    render(() => <TorrentsPage />)
    seed()
    fireEvent.click(row('Debian netinst'))
    fireEvent.click(row('Ubuntu ISO'), { ctrlKey: true })
    fireEvent.keyDown(grid(), { key: 'F2' })
    expect(rename).not.toHaveBeenCalled()
    fireEvent.keyDown(grid(), { key: 'c', ctrlKey: true })
    expect(copytext.copyText).toHaveBeenCalledWith('Ubuntu ISO\nDebian netinst')
    expect(await screen.findByText('已复制')).toBeTruthy()

    fireEvent.click(row('Big Buck Bunny'))
    fireEvent.keyDown(grid(), { key: 'F2' })
    expect(rename).toHaveBeenCalledTimes(1)
    // The menu tells the keys.
    fireEvent.contextMenu(row('Big Buck Bunny'))
    const menu = screen.getByRole('menu')
    expect(menu.getAttribute('aria-label')).toBe('Big Buck Bunny')
    expect(within(menu).getByRole('menuitem', { name: /重命名/ }).textContent).toContain('F2')
    expect(within(menu).getByRole('menuitem', { name: /复制名称/ }).textContent).toMatch(/Ctrl\+C|⌘C/)
    fireEvent.keyDown(menu, { key: 'Escape' })
    expect(screen.queryByRole('menu')).toBeNull()
    vi.mocked(actions.torrentMenu).mockImplementation(() => [])
  })

  it('opens the add dialog with links pasted outside a text field', () => {
    render(() => <TorrentsPage />)
    seed()
    const data = { getData: (type: string) => (type === 'text/plain' ? 'look: magnet:?xt=urn:btih:abc' : ''), files: [] }
    fireEvent.paste(document.body, { clipboardData: data })
    expect(actions.openAddDialog).toHaveBeenCalledWith({ urls: 'magnet:?xt=urn:btih:abc' })
  })

  it('hands sidebar entries their menu and the torrents they stand for', () => {
    render(() => <TorrentsPage />)
    seed()
    fireEvent.contextMenu(within(side()).getByRole('button', { name: /Linux\s*2/ }))
    const menu = screen.getByRole('menu')
    fireEvent.click(within(menu).getByRole('menuitem', { name: '开始种子' }))
    expect(actions.startTorrents).toHaveBeenCalledWith(['aa', 'bb'])
    fireEvent.contextMenu(within(side()).getByRole('button', { name: /Empty\s*0/ }))
    fireEvent.click(within(screen.getByRole('menu')).getByRole('menuitem', { name: '删除未使用的分类' }))
    expect(actions.confirmRemoveCategories).toHaveBeenCalledWith(['Empty'])
  })
})

describe('TorrentsPage across Web API versions', () => {
  afterEach(() => setApiVersion('2.11.0'))
  const statusBar = () => screen.getByRole('group', { name: '状态栏' })
  const flags = (error: boolean, other: boolean, warning: boolean) => ({
    has_tracker_error: error,
    has_other_announce_error: other,
    has_tracker_warning: warning,
  })

  it('lists the tracker trouble entries with counts on 2.11.7+, and filters by them as the official WebUI does', () => {
    setApiVersion('2.16.2')
    render(() => <TorrentsPage />)
    seed()
    apply({ torrents: { aa: flags(true, false, true), bb: flags(false, true, false), cc: flags(false, false, false) } })
    const entry = (name: RegExp) => within(side()).getByRole('button', { name })
    expect(entry(/^跟踪器错误\s*1$/)).toBeTruthy()
    expect(entry(/^其他错误\s*1$/).classList.contains('tp-ic-danger')).toBe(true)
    expect(entry(/^警告\s*1$/).classList.contains('tp-ic-warn')).toBe(true)

    fireEvent.click(entry(/^跟踪器错误/))
    expect(filters().tracker).toBe('#error')
    expect(rowNames()).toEqual(['Ubuntu ISO'])
    fireEvent.click(entry(/^其他错误/))
    expect(rowNames()).toEqual(['Debian netinst'])
    fireEvent.click(entry(/^警告/))
    expect(rowNames()).toEqual(['Ubuntu ISO'])
    // The flags follow the refreshes; an entry with nothing in it loses its tint.
    apply({ torrents: { cc: flags(false, false, true), bb: flags(false, false, false) } })
    expect(rowNames()).toEqual(['Ubuntu ISO', 'Big Buck Bunny'])
    expect(entry(/^警告\s*2$/).getAttribute('aria-pressed')).toBe('true')
    expect(entry(/^其他错误\s*0$/).classList.contains('tp-ic-danger')).toBe(false)
    // Picked, the entry is no quiet tracker host kept in the list.
    expect(within(side()).queryByRole('button', { name: /#warning/ })).toBeNull()

    fireEvent.contextMenu(entry(/^警告/))
    fireEvent.click(within(screen.getByRole('menu')).getByRole('menuitem', { name: '开始种子' }))
    expect(actions.startTorrents).toHaveBeenCalledWith(['aa', 'cc'])
  })

  it('shows them for a server that sends the flags whatever version it reports', () => {
    render(() => <TorrentsPage />)
    seed()
    expect(within(side()).queryByRole('button', { name: /^跟踪器错误/ })).toBeNull()
    apply({ torrents: { aa: flags(true, false, false), bb: flags(false, false, false), cc: flags(false, false, false) } })
    expect(within(side()).getByRole('button', { name: /^跟踪器错误\s*1$/ })).toBeTruthy()
  })

  it('leaves them out before 2.11.7, and drops such a filter kept from a newer server', () => {
    setFilters({ ...DEFAULT_FILTERS, tracker: '#warning' })
    render(() => <TorrentsPage />)
    seed()
    expect(within(side()).queryByRole('button', { name: /^跟踪器错误|^其他错误|^警告/ })).toBeNull()
    expect(filters().tracker).toBeNull()
    expect(rowNames()).toHaveLength(3)
  })

  it('says in the status bar when the whole session is paused (2.16.2), and nothing on older servers', () => {
    setApiVersion('2.16.2')
    render(() => <TorrentsPage />)
    seed()
    expect(within(statusBar()).queryByText('会话已暂停')).toBeNull()
    apply({ server_state: { session_state: true } })
    const paused = within(statusBar()).getByText('会话已暂停')
    expect(paused.closest('.tp-paused')?.getAttribute('title')).toBe('qBittorrent 的整个会话已暂停：所有种子都不会收发数据\n点击恢复会话')
    apply({ server_state: { session_state: false } })
    expect(within(statusBar()).queryByText('会话已暂停')).toBeNull()
  })

  it('nests categories always from 2.15, which no longer sends use_subcategories, and not before unless it is on', () => {
    const nested = () =>
      apply({
        full_update: true,
        torrents: {
          aa: { name: 'Ubuntu ISO', state: 'downloading', category: 'Linux' },
          bb: { name: 'Debian netinst', state: 'stoppedDL', category: 'Linux/Debian' },
        },
        categories: { Linux: { name: 'Linux', savePath: '' }, 'Linux/Debian': { name: 'Linux/Debian', savePath: '' } },
        server_state: { connection_status: 'connected' },
      })
    render(() => <TorrentsPage />)
    nested()
    expect(within(side()).getByRole('button', { name: /^Linux\s*1$/ })).toBeTruthy()
    expect(within(side()).getByRole('button', { name: /^Linux\/Debian\s*1$/ })).toBeTruthy()
    cleanup()

    setApiVersion('2.15.0')
    render(() => <TorrentsPage />)
    nested()
    fireEvent.click(within(side()).getByRole('button', { name: /^Linux\s*2$/ }))
    expect(rowNames()).toEqual(['Debian netinst', 'Ubuntu ISO'])
    fireEvent.click(within(side()).getByRole('button', { name: /^Debian\s*1$/ }))
    expect(rowNames()).toEqual(['Debian netinst'])
  })

  it('offers the share limit columns when the torrents carry them (2.12+ / 2.15.3+)', async () => {
    render(() => <TorrentsPage />)
    seed()
    const chooser = () => {
      fireEvent.click(screen.getByRole('button', { name: '显示的列' }))
      return screen.getByRole('menu')
    }
    const offered = (menu: HTMLElement) => within(menu).queryAllByRole('menuitemcheckbox').map((m) => m.textContent)
    let menu = chooser()
    expect(offered(menu)).not.toContain('达到限制时的操作')
    expect(offered(menu)).not.toContain('分享限制模式')
    fireEvent.keyDown(menu, { key: 'Escape' })
    expect(screen.queryByRole('menu')).toBeNull()

    const share = { share_limit_action: 'RemoveWithContent', share_limits_mode: 'MatchAll' } as const
    apply({ torrents: { aa: share, bb: share, cc: share } })
    menu = chooser()
    expect(within(menu).getByRole('menuitemcheckbox', { name: '分享限制模式' }).getAttribute('aria-checked')).toBe('false')
    fireEvent.click(within(menu).getByRole('menuitemcheckbox', { name: '达到限制时的操作' }))
    expect(within(grid()).getAllByRole('columnheader').map((h) => h.textContent)).toContain('达到限制时的操作')
    expect(row('Ubuntu ISO').textContent).toContain('删除种子及其内容')
    // The chooser opens again for the next tick: close it.
    fireEvent.keyDown(await screen.findByRole('menu'), { key: 'Escape' })
    expect(screen.queryByRole('menu')).toBeNull()
  })
})

describe('TorrentsPage on a phone', () => {
  const phoneQuery = () => ({ matches: true, addEventListener() {}, removeEventListener() {} }) as unknown as MediaQueryList
  beforeEach(() => initViewport(phoneQuery))
  afterEach(() => {
    vi.useRealTimers()
    initViewport(undefined)
  })

  it('shows two-line rows and the filters in a drawer that closes on a pick', () => {
    render(() => <TorrentsPage />)
    seed()
    expect(grid().querySelectorAll('.tp-pr').length).toBe(3)
    expect(screen.queryByRole('navigation', { name: '筛选' })).toBeNull()
    fireEvent.click(within(screen.getByRole('toolbar', { name: '种子工具栏' })).getByRole('button', { name: '筛选' }))
    const drawer = screen.getByRole('dialog', { name: '筛选' })
    fireEvent.click(within(drawer).getByRole('button', { name: /做种中\s*1/ }))
    expect(screen.queryByRole('dialog', { name: '筛选' })).toBeNull()
    expect(rowNames()).toEqual(['Big Buck Bunny'])
  })

  it('opens a row sheet on tap, and the details full-screen from it', () => {
    render(() => <TorrentsPage />)
    seed()
    const r = row('Debian netinst')
    fireEvent.pointerDown(r, { pointerType: 'touch', pointerId: 1 })
    fireEvent.pointerUp(r, { pointerType: 'touch', pointerId: 1 })
    fireEvent.click(r)
    const sheet = screen.getByRole('menu')
    fireEvent.click(within(sheet).getByRole('menuitem', { name: '查看详情' }))
    const full = screen.getByRole('dialog', { name: 'Debian netinst' })
    expect(within(full).getByTestId('details').textContent).toBe('bb')
    fireEvent.keyDown(full, { key: 'Escape' })
    expect(screen.queryByRole('dialog', { name: 'Debian netinst' })).toBeNull()
  })

  it('selects with a long press, then toggles rows with taps in the selection bar mode', () => {
    vi.useFakeTimers()
    render(() => <TorrentsPage />)
    seed()
    const a = row('Ubuntu ISO')
    fireEvent.pointerDown(a, { pointerType: 'touch', pointerId: 1, clientX: 5, clientY: 5 })
    vi.advanceTimersByTime(600)
    fireEvent.pointerUp(a, { pointerType: 'touch', pointerId: 1 })
    fireEvent.click(a) // the click a lifted finger sends is not a tap
    const bar = screen.getByRole('toolbar', { name: '已选择 1 个' })
    expect(bar).toBeTruthy()

    const b = row('Big Buck Bunny')
    fireEvent.pointerDown(b, { pointerType: 'touch', pointerId: 2 })
    fireEvent.pointerUp(b, { pointerType: 'touch', pointerId: 2 })
    fireEvent.click(b)
    expect(screen.getByRole('toolbar', { name: '已选择 2 个' })).toBeTruthy()
    fireEvent.click(within(screen.getByRole('toolbar', { name: '已选择 2 个' })).getByRole('button', { name: '取消' }))
    expect(screen.queryByRole('toolbar', { name: /已选择/ })).toBeNull()
  })
})
