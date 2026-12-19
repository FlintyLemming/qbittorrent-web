import { fireEvent, render, screen, waitFor, within } from '@solidjs/testing-library'
import { createSignal } from 'solid-js'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Torrent } from '~/api/types'
import { setApiVersion } from '~/api/version'
import { DetailsPanel } from '~/pages/torrents/details/DetailsPanel'
import { clearPollCache } from '~/pages/torrents/details/poller'
import { resetWebSeedSupport } from '~/pages/torrents/details/webseeds'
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

const A = 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa'
const B = 'bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb'

const tracker = (url: string, msg = '') => ({ url, tier: 0, status: 2, num_peers: 1, num_seeds: 1, num_leeches: 0, num_downloaded: 0, msg })

beforeAll(() => {
  HTMLCanvasElement.prototype.getContext = (() => null) as typeof HTMLCanvasElement.prototype.getContext
})
beforeEach(() => {
  localStorage.clear()
  clearPollCache()
  resetWebSeedSupport()
  setApiVersion('2.11.2')
  live.setSync('torrents', {
    [A]: { hash: A, name: 'Torrent A', state: 'downloading', has_metadata: true, trackers_count: 1, num_seeds: 2, num_leechs: 5, progress: 0.5 },
    [B]: { hash: B, name: 'Torrent B', state: 'uploading', has_metadata: true, trackers_count: 1, num_seeds: 0, num_leechs: 1, progress: 1 },
  })
})
afterEach(() => {
  vi.unstubAllGlobals()
  document.body.innerHTML = ''
})

describe('DetailsPanel across ticks and torrents', () => {
  it('keeps the tab buttons (and the keyboard focus on them) while the live counts change', async () => {
    fakeServer({ 'torrents/properties': () => new Response('', { status: 404 }), 'torrents/pieceStates': () => [] })
    render(() => <DetailsPanel hash={A} />)
    const peersTab = screen.getByRole('tab', { name: /用户\s*7/ })
    peersTab.focus()
    live.setSync('torrents', A, 'num_seeds', 9)
    await Promise.resolve()
    expect(screen.getByRole('tab', { name: /用户\s*14/ })).toBe(peersTab)
    expect(document.activeElement).toBe(peersTab)
  })

  it('drops the previous torrent’s trackers at once when the hash changes, and asks for the new one', async () => {
    let answerB: ((v: unknown) => void) | undefined
    const calls = fakeServer({
      'torrents/trackers': (c) =>
        c.query.get('hash') === A ? [tracker('udp://a.example.org:1/announce', 'from A')] : new Promise((r) => (answerB = r)),
    })
    const [hash, setHash] = createSignal(A)
    render(() => <DetailsPanel hash={hash()} />)
    fireEvent.click(screen.getByRole('tab', { name: /跟踪器/ }))
    const grid = await screen.findByRole('grid', { name: '跟踪器列表' })
    await within(grid).findByText('from A')
    const row = within(grid).getByText('from A').closest('[role="row"]') as HTMLElement
    fireEvent.mouseDown(row, { button: 0 })
    expect((screen.getByRole('button', { name: '移除跟踪器' }) as HTMLButtonElement).disabled).toBe(false)

    setHash(B)
    await waitFor(() => expect(calls.some((c) => c.query.get('hash') === B)).toBe(true))
    // B has not answered yet: nothing of A is left, and nothing is selected.
    expect(within(grid).queryByText('from A')).toBeNull()
    expect((screen.getByRole('button', { name: '移除跟踪器' }) as HTMLButtonElement).disabled).toBe(true)
    answerB?.([tracker('udp://b.example.org:1/announce', 'from B')])
    expect(await within(grid).findByText('from B')).toBeTruthy()
  })

  it('starts the peers of a newly shown torrent from rid 0, never merging onto the last one', async () => {
    const calls = fakeServer({
      'sync/torrentPeers': (c) => {
        const h = c.query.get('hash')
        const rid = Number(c.query.get('rid'))
        const ip = h === A ? '198.51.100.1' : '198.51.100.2'
        return rid === 0
          ? { rid: 1, full_update: true, peers: { [`${ip}:6881`]: { ip, port: 6881, client: `client of ${h === A ? 'A' : 'B'}` } } }
          : { rid: rid + 1 }
      },
    })
    const [hash, setHash] = createSignal(A)
    render(() => <DetailsPanel hash={hash()} />)
    fireEvent.click(screen.getByRole('tab', { name: /用户/ }))
    const grid = await screen.findByRole('grid', { name: '用户列表' })
    await within(grid).findByText('client of A')
    setHash(B)
    await within(grid).findByText('client of B')
    expect(within(grid).queryByText('client of A')).toBeNull()
    const peerCalls = calls.filter((c) => c.path === 'sync/torrentPeers').map((c) => `${c.query.get('hash')?.[0]}:${c.query.get('rid')}`)
    expect(peerCalls).toEqual(['a:0', 'b:0'])
  })

  it('offers web seed editing only from Web API 2.11.3 (qBittorrent 5.1) on', async () => {
    fakeServer({ 'torrents/webseeds': () => [{ url: 'https://mirror.example.org/a/' }] })
    render(() => <DetailsPanel hash={A} />)
    fireEvent.click(screen.getByRole('tab', { name: /HTTP 源/ }))
    const grid = await screen.findByRole('grid', { name: 'HTTP 源列表' })
    await within(grid).findByText('https://mirror.example.org/a/')
    expect(screen.queryByRole('button', { name: '添加' })).toBeNull()
    expect(screen.queryByRole('button', { name: '移除 HTTP 源' })).toBeNull()
    expect(screen.getByRole('button', { name: '复制 URL' })).toBeTruthy()
  })

  it('adds web seeds joined by "|" on 5.1, and drops the editing once the server answers 404 for a torrent it has', async () => {
    setApiVersion('2.11.4')
    let supported = true
    const calls = fakeServer({
      'torrents/webseeds': () => [],
      'torrents/addWebSeeds': () => (supported ? '' : new Response('Not Found', { status: 404 })),
    })
    render(() => <DetailsPanel hash={A} />)
    fireEvent.click(screen.getByRole('tab', { name: /HTTP 源/ }))
    expect(await screen.findByText('没有 HTTP 源')).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: '添加' }))
    let dialog = await screen.findByRole('dialog')
    fireEvent.input(dialog.querySelector('textarea')!, { target: { value: 'https://m1.example.org/\nhttps://m2.example.org/\n' } })
    fireEvent.click(within(dialog).getByRole('button', { name: '添加' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    const post = calls.find((c) => c.path === 'torrents/addWebSeeds')!
    expect(post.body.get('hash')).toBe(A)
    expect(post.body.get('urls')).toBe('https://m1.example.org/|https://m2.example.org/')

    supported = false
    fireEvent.click(screen.getByRole('button', { name: '添加' }))
    dialog = await screen.findByRole('dialog')
    fireEvent.input(dialog.querySelector('textarea')!, { target: { value: 'https://m3.example.org/' } })
    fireEvent.click(within(dialog).getByRole('button', { name: '添加' }))
    expect(await within(dialog).findByText('此版本的 qBittorrent 不支持编辑 HTTP 源')).toBeTruthy()
    expect(screen.queryByRole('button', { name: '移除 HTTP 源' })).toBeNull()
  })

  it('does not claim "no trackers" when the list could not be loaded, and recovers on retry', async () => {
    let fail = true
    fakeServer({ 'torrents/trackers': () => (fail ? new Response('boom', { status: 500 }) : [tracker('udp://t.example.org:1/announce', 'ok now')]) })
    render(() => <DetailsPanel hash={A} />)
    fireEvent.click(screen.getByRole('tab', { name: /跟踪器/ }))
    // A 5xx body says nothing useful (lib/errors): the status is shown instead.
    expect(await screen.findByText('加载失败：请求失败（HTTP 500）')).toBeTruthy()
    expect(screen.queryByText('没有跟踪器')).toBeNull()
    fail = false
    fireEvent.click(screen.getByRole('button', { name: '重试' }))
    expect(await screen.findByText('ok now')).toBeTruthy()
    expect(screen.queryByText(/加载失败/)).toBeNull()
  })

  it('reports how many peers the server really added', async () => {
    fakeServer({
      'sync/torrentPeers': () => ({ rid: 1, full_update: true, peers: {} }),
      'torrents/addPeers': () => JSON.stringify({ [A]: { added: 1, failed: 1 } }),
    })
    render(() => <DetailsPanel hash={A} />)
    fireEvent.click(screen.getByRole('tab', { name: /用户/ }))
    expect(await screen.findByText('没有已连接的用户')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: '添加' }))
    const dialog = await screen.findByRole('dialog')
    const ta = dialog.querySelector('textarea')!
    fireEvent.input(ta, { target: { value: ' , ' } })
    fireEvent.click(within(dialog).getByRole('button', { name: '添加' }))
    expect(await within(dialog).findByText(/不是有效的地址/)).toBeTruthy()
    fireEvent.input(ta, { target: { value: '203.0.113.7:6881\n203.0.113.8:6881' } })
    fireEvent.click(within(dialog).getByRole('button', { name: '添加' }))
    expect(await screen.findByText('已添加 1 个用户，1 个未能添加')).toBeTruthy()
  })
})
