import { cleanup, fireEvent, render, screen, waitFor } from '@solidjs/testing-library'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { mainLog, peerLog } from '~/api/log'
import { resetClearMarks } from '~/pages/log/feed'
import LogPage from '~/pages/log/LogPage'
import { initRouter, navigate, route } from '~/state/router'

// A server whose logs hold one entry each (ids 7 and 3): it answers with the entries after last_known_id.
vi.mock('~/api/log', () => ({
  mainLog: vi.fn(async (last: number) => (last < 7 ? [{ id: 7, type: 2, message: 'qBittorrent v5.0.2 started', timestamp: 1_766_000_000 }] : [])),
  peerLog: vi.fn(async (last: number) => (last < 3 ? [{ id: 3, ip: '10.0.0.1', blocked: true, reason: 'IP filter', timestamp: 1_766_000_000 }] : [])),
}))

beforeEach(() => {
  localStorage.clear()
  resetClearMarks()
  vi.mocked(mainLog).mockClear()
  vi.mocked(peerLog).mockClear()
  initRouter()
})
afterEach(cleanup)

describe('log page', () => {
  it('opens the general log by default and polls only it', async () => {
    navigate('/log')
    render(() => <LogPage sub={route().sub} />)
    expect(await screen.findByText('qBittorrent v5.0.2 started')).toBeTruthy()
    const tab = screen.getByRole('tab', { name: '常规日志' })
    expect(tab.getAttribute('aria-selected')).toBe('true')
    expect(tab.querySelector('svg')).toBeTruthy()
    const panel = screen.getByRole('tabpanel', { name: '常规日志' })
    expect(panel.id).toBeTruthy()
    expect(tab.getAttribute('aria-controls')).toBe(panel.id)
    expect(mainLog).toHaveBeenCalledWith(-1)
    expect(peerLog).not.toHaveBeenCalled()
  })

  it('switches views through the route and keeps what was fetched', async () => {
    navigate('/log/main')
    render(() => <LogPage sub={route().sub} />)
    await screen.findByText('qBittorrent v5.0.2 started')

    fireEvent.click(screen.getByRole('tab', { name: '封禁 IP' }))
    expect(location.hash).toBe('#/log/peers')
    expect(await screen.findByText('10.0.0.1')).toBeTruthy()
    expect(peerLog).toHaveBeenCalledWith(-1)
    expect(screen.getByRole('tab', { name: '封禁 IP' }).getAttribute('aria-controls')).toBe(screen.getByRole('tabpanel', { name: '封禁 IP' }).id)

    fireEvent.click(screen.getByRole('tab', { name: '常规日志' }))
    expect(await screen.findByText('qBittorrent v5.0.2 started')).toBeTruthy()
    // Back on the general log it asks only from the entry it already has (sent back to show the server is the same one).
    await waitFor(() => expect(vi.mocked(mainLog).mock.calls.map((c) => c[0])).toContain(6))
    expect(vi.mocked(mainLog).mock.calls.filter((c) => c[0] === -1)).toHaveLength(1)
    expect(screen.getAllByText('qBittorrent v5.0.2 started')).toHaveLength(1)
  })

  it('shows the statistics view, waiting for the first sync', async () => {
    navigate('/log/stats')
    render(() => <LogPage sub={route().sub} />)
    expect(screen.getByRole('tab', { name: '统计' }).getAttribute('aria-selected')).toBe('true')
    expect(screen.getByRole('tab', { name: '统计' }).getAttribute('aria-controls')).toBe(screen.getByRole('tabpanel', { name: '统计' }).id)
    expect(screen.getByText('正在获取统计数据…')).toBeTruthy()
    expect(mainLog).not.toHaveBeenCalled()
    expect(peerLog).not.toHaveBeenCalled()
  })
})
