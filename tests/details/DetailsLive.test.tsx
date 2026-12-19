import { render, screen, fireEvent } from '@solidjs/testing-library'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Torrent } from '~/api/types'
import { DetailsPanel } from '~/pages/torrents/details/DetailsPanel'
import { clearPollCache } from '~/pages/torrents/details/poller'
import { fakeServer } from './fakeServer'

// A live store the test drives, in place of the maindata poller.
const live = await vi.hoisted(async () => {
  const { createStore } = await import('solid-js/store')
  const [sync, setSync] = createStore({
    ready: true,
    offline: false,
    torrents: {} as Record<string, Partial<Torrent>>,
    server: { refresh_interval: 1500 },
  })
  return { sync, setSync }
})
vi.mock('~/state/sync', () => ({ sync: live.sync, syncNow: async () => {} }))

const HASH = '0123456789abcdef0123456789abcdef01234567'

beforeAll(() => {
  HTMLCanvasElement.prototype.getContext = (() => null) as typeof HTMLCanvasElement.prototype.getContext
})
beforeEach(() => {
  localStorage.clear()
  clearPollCache()
  live.setSync('torrents', { [HASH]: { hash: HASH, name: 'Big Buck Bunny', state: 'metaDL', has_metadata: false, trackers_count: 3, num_seeds: 2, num_leechs: 5, progress: 0 } })
})
afterEach(() => {
  vi.unstubAllGlobals()
  document.body.innerHTML = ''
})

describe('DetailsPanel with live torrent data', () => {
  it('names itself after the torrent and counts trackers and peers on the tabs', () => {
    fakeServer({ 'torrents/properties': () => new Response('', { status: 404 }), 'torrents/pieceStates': () => [] })
    render(() => <DetailsPanel hash={HASH} />)
    expect(screen.getByRole('region', { name: '“Big Buck Bunny”的详细信息' })).toBeTruthy()
    expect(screen.getByRole('tab', { name: /跟踪器\s*3/ })).toBeTruthy()
    expect(screen.getByRole('tab', { name: /用户\s*7/ })).toBeTruthy()
  })

  it('waits for metadata before listing files', async () => {
    fakeServer({ 'torrents/files': () => [] })
    render(() => <DetailsPanel hash={HASH} />)
    fireEvent.click(screen.getByRole('tab', { name: /内容/ }))
    expect(await screen.findByText('正在获取元数据…')).toBeTruthy()
    expect(screen.queryByRole('grid')).toBeNull()
  })

  it('says so when the torrent is gone, and stops asking', async () => {
    const calls = fakeServer({ 'torrents/trackers': () => [] })
    live.setSync('torrents', HASH, undefined as unknown as Partial<Torrent>)
    render(() => <DetailsPanel hash={HASH} />)
    expect(screen.getByText('该种子已不存在')).toBeTruthy()
    fireEvent.click(screen.getByRole('tab', { name: /跟踪器/ }))
    await Promise.resolve()
    expect(calls).toHaveLength(0)
  })

  it('reports an unreachable server in the tab, with a retry', async () => {
    vi.stubGlobal('fetch', async () => {
      throw new TypeError('Failed to fetch')
    })
    render(() => <DetailsPanel hash={HASH} />)
    fireEvent.click(screen.getByRole('tab', { name: /跟踪器/ }))
    expect(await screen.findByText('加载失败：无法连接到 qBittorrent')).toBeTruthy()
    expect(screen.getByRole('button', { name: '重试' })).toBeTruthy()
  })
})
