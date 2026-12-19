import { cleanup, fireEvent, render, screen, waitFor, within } from '@solidjs/testing-library'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ApiError } from '~/api/http'
import type { LogEntry, LogType, PeerLogEntry } from '~/api/types'
import { copyText } from '~/lib/copytext'
import { mainEntry } from '~/pages/log/entries'
import { createLogFeed, resetClearMarks } from '~/pages/log/feed'
import { MainLogView } from '~/pages/log/MainLogView'
import { PeerLogView } from '~/pages/log/PeerLogView'
import { closeMenu } from '~/ui/Menu'

vi.mock('~/lib/copytext', () => ({ copyText: vi.fn(async () => true) }))

const entry = (id: number, type: LogType, message: string): LogEntry => ({ id, type, message, timestamp: 1_766_000_000 + id })
const LOG = [
  entry(0, 1, 'qBittorrent v5.0.2 started'),
  entry(1, 2, 'Trying to listen on 0.0.0.0:6881'),
  entry(2, 4, 'UPnP/NAT-PMP port mapping failed'),
  entry(3, 8, 'Failed to load torrent: file is corrupt'),
]

async function mainView(fetch: (lastId: number) => Promise<unknown> = async (last) => LOG.filter((e) => e.id > last)) {
  const spy = vi.fn(fetch)
  const feed = createLogFeed<LogEntry>('main', spy)
  render(() => <MainLogView feed={feed} />)
  await feed.refresh()
  return { feed, fetch: spy }
}

const rows = () => [...document.querySelectorAll<HTMLElement>('.ft-row')]
const status = () => document.querySelector('.lg-stat')?.textContent ?? ''

beforeEach(() => {
  localStorage.clear()
  resetClearMarks()
  vi.mocked(copyText).mockClear()
})
afterEach(() => {
  closeMenu()
  cleanup()
})

describe('general log view', () => {
  it('lists entries oldest first with their level', async () => {
    await mainView()
    expect(rows().map((r) => r.dataset.key)).toEqual(['0', '1', '2', '3'])
    expect(within(rows()[2]!).getByText('警告')).toBeTruthy()
    expect(rows()[3]!.classList.contains('critical')).toBe(true)
    expect(status()).toContain('共 4 条')
    expect(screen.getByRole('grid').getAttribute('aria-multiselectable')).toBe('true')
  })

  it('survives entries with missing fields', async () => {
    const feed = createLogFeed<LogEntry>('main', async () => [{ id: 0, timestamp: 1_766_000_000 }, { id: 1, type: 4, message: null }], {
      normalize: mainEntry,
    })
    render(() => <MainLogView feed={feed} />)
    await feed.refresh()
    expect(rows()).toHaveLength(2)
    fireEvent.input(screen.getByRole('searchbox'), { target: { value: 'x' } })
    expect(rows()).toHaveLength(0)
  })

  it('filters by level on the rows it has, without asking the server again', async () => {
    const { fetch } = await mainView()
    const chip = screen.getByRole('button', { name: /警告/ })
    expect(chip.getAttribute('aria-pressed')).toBe('true')
    fireEvent.click(chip)
    expect(chip.getAttribute('aria-pressed')).toBe('false')
    expect(screen.queryByText('UPnP/NAT-PMP port mapping failed')).toBeNull()
    expect(fetch).toHaveBeenCalledTimes(1)
    expect(localStorage.getItem('qbw.log.levels')).toBe(String(15 ^ 4))
    expect(status()).toContain('显示 3 条')
  })

  it('filters by text and offers to clear the filter when nothing matches', async () => {
    await mainView()
    const box = screen.getByRole('searchbox')
    fireEvent.input(box, { target: { value: 'LISTEN' } })
    expect(rows().map((r) => r.dataset.key)).toEqual(['1'])
    fireEvent.input(box, { target: { value: 'no such thing' } })
    expect(rows()).toHaveLength(0)
    fireEvent.click(screen.getByRole('button', { name: '清除筛选' }))
    expect(rows()).toHaveLength(4)
  })

  it('selects with click, Shift and Ctrl, and copies the selected rows', async () => {
    await mainView()
    fireEvent.click(rows()[0]!)
    fireEvent.click(rows()[2]!, { shiftKey: true })
    expect(document.querySelectorAll('.ft-row.sel')).toHaveLength(3)
    fireEvent.click(rows()[1]!, { ctrlKey: true })
    expect(document.querySelectorAll('.ft-row.sel')).toHaveLength(2)
    expect(status()).toContain('已选择 2 条')
    expect(document.querySelector('.lg-stat .counted b')?.textContent).toBe('4')

    fireEvent.keyDown(screen.getByRole('grid'), { key: 'c', ctrlKey: true })
    await waitFor(() => expect(copyText).toHaveBeenCalledTimes(1))
    const lines = vi.mocked(copyText).mock.calls[0]![0].split('\n')
    expect(lines).toHaveLength(2)
    expect(lines[0]).toMatch(/ - 普通 - qBittorrent v5\.0\.2 started$/)
    expect(lines[1]).toMatch(/ - 警告 - UPnP\/NAT-PMP port mapping failed$/)
  })

  it('moves and extends the selection from the keyboard', async () => {
    await mainView()
    const grid = screen.getByRole('grid')
    fireEvent.keyDown(grid, { key: 'ArrowDown' })
    expect(document.querySelector('.ft-row.sel')?.getAttribute('data-key')).toBe('0')
    fireEvent.keyDown(grid, { key: 'ArrowDown', shiftKey: true })
    fireEvent.keyDown(grid, { key: 'ArrowDown', shiftKey: true })
    expect(document.querySelectorAll('.ft-row.sel')).toHaveLength(3)
    fireEvent.keyDown(grid, { key: 'a', metaKey: true })
    expect(document.querySelectorAll('.ft-row.sel')).toHaveLength(4)
    fireEvent.keyDown(grid, { key: 'Escape' })
    expect(document.querySelectorAll('.ft-row.sel')).toHaveLength(0)
  })

  it('copies messages only from the row menu, named after the row', async () => {
    await mainView()
    fireEvent.contextMenu(rows()[3]!)
    const menu = await screen.findByRole('menu', { name: 'Failed to load torrent: file is corrupt' })
    fireEvent.click(within(menu).getByRole('menuitem', { name: '复制消息' }))
    await waitFor(() => expect(copyText).toHaveBeenCalledWith('Failed to load torrent: file is corrupt'))
  })

  it('opens the row menu from the keyboard with its first item highlighted', async () => {
    await mainView()
    const grid = screen.getByRole('grid')
    fireEvent.keyDown(grid, { key: 'ArrowDown' })
    fireEvent.keyDown(grid, { key: 'ContextMenu' })
    const menu = await screen.findByRole('menu', { name: 'qBittorrent v5.0.2 started' })
    const first = within(menu).getAllByRole('menuitem')[0]!
    expect(menu.getAttribute('aria-activedescendant')).toBe(first.id)
    expect(first.textContent).toContain('复制')
  })

  it('says when the clipboard refused', async () => {
    vi.mocked(copyText).mockResolvedValueOnce(false)
    await mainView()
    fireEvent.click(rows()[0]!)
    fireEvent.keyDown(screen.getByRole('grid'), { key: 'c', ctrlKey: true })
    expect(await screen.findByText('无法复制到剪贴板')).toBeTruthy()
  })

  it('clears the view and undoes it', async () => {
    const { feed } = await mainView()
    fireEvent.click(screen.getByRole('button', { name: '清空视图' }))
    expect(rows()).toHaveLength(0)
    expect(screen.getByText('视图已清空，新的日志会显示在这里')).toBeTruthy()
    expect(feed.cleared()).toBe(true)
    fireEvent.click(await screen.findByRole('button', { name: '撤销' }))
    expect(rows()).toHaveLength(4)
  })

  it('says why the log could not be loaded and retries', async () => {
    let fail = true
    const { fetch } = await mainView(async () => {
      if (fail) throw new ApiError(0, 'Failed to fetch')
      return LOG
    })
    expect(screen.getByRole('alert').textContent).toContain('无法加载日志')
    expect(screen.getByText('无法连接到 qBittorrent')).toBeTruthy()
    expect(status()).toContain('刷新失败：无法连接到 qBittorrent')
    fail = false
    fireEvent.click(screen.getByRole('button', { name: '重试' }))
    await waitFor(() => expect(rows()).toHaveLength(4))
    expect(fetch).toHaveBeenCalledTimes(2)
    expect(status()).toContain('每 2 秒自动刷新')
  })

  it('shows the server’s own message for a refusal', async () => {
    await mainView(async () => {
      throw new ApiError(409, 'Log is disabled')
    })
    expect(screen.getByText('Log is disabled')).toBeTruthy()
  })

  it('toggles following the newest row, remembered', async () => {
    await mainView()
    const follow = screen.getByRole('button', { name: '跟随最新' })
    expect(follow.getAttribute('aria-pressed')).toBe('true')
    expect(follow.classList.contains('on')).toBe(false) // the shared [aria-pressed] look, no class of its own
    fireEvent.click(follow)
    expect(follow.getAttribute('aria-pressed')).toBe('false')
    expect(localStorage.getItem('qbw.log.follow')).toBe('false')
  })
})

describe('blocked IP view', () => {
  it('lists blocked and banned peers and filters by IP or reason', async () => {
    const peers: PeerLogEntry[] = [
      { id: 0, ip: '10.0.0.1', blocked: true, reason: 'IP filter', timestamp: 1_766_000_000 },
      { id: 1, ip: '2001:db8::7', blocked: false, reason: '', timestamp: 1_766_000_100 },
    ]
    const feed = createLogFeed<PeerLogEntry>('peers', async () => peers)
    render(() => <PeerLogView feed={feed} />)
    await feed.refresh()
    expect(within(rows()[0]!).getByText('已屏蔽')).toBeTruthy()
    expect(within(rows()[1]!).getByText('已封禁')).toBeTruthy()
    expect(within(rows()[1]!).getByText('未注明原因')).toBeTruthy()
    fireEvent.input(screen.getByRole('searchbox'), { target: { value: 'db8' } })
    expect(rows().map((r) => r.dataset.key)).toEqual(['1'])
  })

  it('says when no IP has been blocked', async () => {
    const feed = createLogFeed<PeerLogEntry>('peers', async () => [])
    render(() => <PeerLogView feed={feed} />)
    await feed.refresh()
    expect(screen.getByText('没有被屏蔽或封禁的 IP')).toBeTruthy()
  })
})
