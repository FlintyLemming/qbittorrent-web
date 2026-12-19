import { fireEvent, render, screen, waitFor, within } from '@solidjs/testing-library'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Torrent } from '~/api/types'
import { setApiVersion } from '~/api/version'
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

const HASH = 'cccccccccccccccccccccccccccccccccccccccc'
const DEST = 'ukeu3k5oycgaauneqgtnvselmt4yemvoilkln7jpvamvfx7dnkdq.b32.i2p'
const A = 'udp://a.example.org:1337/announce'
const B = 'https://b.example.org/announce'
const C = 'udp://c.example.org:6969/announce'

const now = () => Math.floor(Date.now() / 1000)
/** torrents/trackers as qBittorrent 5.3 (Web API 2.16.2) answers. */
const trackers53 = () => [
  { url: '** [DHT] **', tier: -1, status: 2, num_peers: 0, num_seeds: 4, num_leeches: 1, num_downloaded: 0, msg: '' },
  {
    url: A,
    tier: 0,
    updating: false,
    status: 2,
    msg: '',
    num_peers: 5,
    num_seeds: 3,
    num_leeches: 2,
    num_downloaded: 40,
    next_announce: now() + 1800,
    min_announce: now() + 60,
    endpoints: [
      { name: '203.0.113.9:1337', updating: false, status: 2, msg: '', bt_version: 1, num_peers: 5, num_seeds: 3, num_leeches: 2, num_downloaded: 40, next_announce: now() + 1800, min_announce: now() + 60 },
      { name: '203.0.113.9:1337', updating: false, status: 6, msg: 'no route', bt_version: 2, num_peers: -1, num_seeds: -1, num_leeches: -1, num_downloaded: -1, next_announce: now() + 30, min_announce: now() },
    ],
  },
  { url: B, tier: 1, updating: false, status: 6, msg: 'unreachable', num_peers: -1, num_seeds: -1, num_leeches: -1, num_downloaded: -1, next_announce: now() + 30, min_announce: now(), endpoints: [] },
  { url: C, tier: 1, updating: true, status: 1, msg: '', num_peers: -1, num_seeds: -1, num_leeches: -1, num_downloaded: -1, next_announce: 0, min_announce: 0, endpoints: [] },
]
/** The same trackers as qBittorrent 5.0 (Web API 2.11.2) answers: no endpoints, no announce times. */
const trackers50 = () => [
  { url: '** [DHT] **', tier: '', status: 2, num_peers: 0, num_seeds: 4, num_leeches: 1, num_downloaded: 0, msg: '' },
  { url: A, tier: 0, status: 2, msg: '', num_peers: 5, num_seeds: 3, num_leeches: 2, num_downloaded: 40 },
  { url: B, tier: 1, status: 4, msg: 'timed out', num_peers: 0, num_seeds: 0, num_leeches: 0, num_downloaded: 0 },
]

beforeAll(() => {
  HTMLCanvasElement.prototype.getContext = (() => null) as typeof HTMLCanvasElement.prototype.getContext
})
beforeEach(() => {
  localStorage.clear()
  clearPollCache()
  live.setSync('torrents', {
    [HASH]: { hash: HASH, name: 'Sintel', state: 'downloading', has_metadata: true, trackers_count: 3, num_seeds: 2, num_leechs: 5, progress: 0.5, availability: 2.5 },
  })
})
afterEach(() => {
  setApiVersion('2.11.0')
  vi.unstubAllGlobals()
  document.body.innerHTML = ''
})

const openTab = (name: RegExp) => fireEvent.click(screen.getByRole('tab', { name }))
const rowOf = (el: Element) => el.closest('[role="row"]') as HTMLElement

describe('trackers on qBittorrent 5.3 (Web API 2.16.2)', () => {
  it('shows statuses 5 / 6 and "updating", the next announce, and endpoints under their tracker', async () => {
    setApiVersion('2.16.2')
    fakeServer({ 'torrents/trackers': trackers53 })
    render(() => <DetailsPanel hash={HASH} />)
    openTab(/跟踪器/)
    const grid = await screen.findByRole('grid', { name: '跟踪器列表' })
    await within(grid).findByText('unreachable')
    expect(within(grid).getByRole('columnheader', { name: '下次汇报' })).toBeTruthy()
    expect(within(rowOf(within(grid).getByText(B))).getByText('无法连接')).toBeTruthy()
    expect(within(rowOf(within(grid).getByText(C))).getByText('更新中…')).toBeTruthy()
    // About 30 minutes for A; nothing for C, whose announce is not scheduled.
    expect(within(rowOf(within(grid).getByText(A))).getByText(/^(29|30)分/)).toBeTruthy()

    // Endpoints are closed at first; the arrow opens them under the tracker.
    expect(within(grid).queryByText('203.0.113.9:1337')).toBeNull()
    fireEvent.click(within(rowOf(within(grid).getByText(A))).getByRole('button', { name: '展开' }))
    const eps = await within(grid).findAllByText('203.0.113.9:1337')
    expect(eps).toHaveLength(2)
    const keys = within(grid).getAllByRole('row').slice(1).map((r) => r.getAttribute('data-key'))
    expect(keys.slice(0, 4)).toEqual(['** [DHT] **', A, `endpoint|${A}|203.0.113.9:1337|1`, `endpoint|${A}|203.0.113.9:1337|2`])
    expect(within(rowOf(eps[1]!)).getByText('v2')).toBeTruthy()
    expect(within(rowOf(eps[1]!)).getByText('无法连接')).toBeTruthy()

    // An endpoint row cannot be edited or removed.
    fireEvent.mouseDown(rowOf(eps[0]!), { button: 0 })
    expect((screen.getByRole('button', { name: '移除跟踪器' }) as HTMLButtonElement).disabled).toBe(true)
    // ← goes back to its tracker, ← again closes it.
    fireEvent.keyDown(grid, { key: 'ArrowLeft' })
    expect(rowOf(within(grid).getByText(A)).getAttribute('aria-selected')).toBe('true')
    fireEvent.keyDown(grid, { key: 'ArrowLeft' })
    await waitFor(() => expect(within(grid).queryByText('203.0.113.9:1337')).toBeNull())
  })

  it('edits the tier alone, sending url and tier but no newUrl', async () => {
    setApiVersion('2.16.2')
    const calls = fakeServer({ 'torrents/trackers': trackers53, 'torrents/editTracker': () => new Response(null, { status: 204 }) })
    render(() => <DetailsPanel hash={HASH} />)
    openTab(/跟踪器/)
    const grid = await screen.findByRole('grid', { name: '跟踪器列表' })
    fireEvent.mouseDown(rowOf(await within(grid).findByText(A)), { button: 0 })
    fireEvent.click(screen.getByRole('button', { name: '编辑跟踪器 URL…' }))
    const dialog = await screen.findByRole('dialog')
    const tier = within(dialog).getByRole('spinbutton', { name: '层级' }) as HTMLInputElement
    expect(tier.value).toBe('0')
    fireEvent.input(tier, { target: { value: '300' } })
    fireEvent.click(within(dialog).getByRole('button', { name: '确定' }))
    expect(await within(dialog).findByText('层级必须是 0 到 255 之间的整数')).toBeTruthy()
    fireEvent.input(tier, { target: { value: '3' } })
    fireEvent.click(within(dialog).getByRole('button', { name: '确定' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    const post = calls.find((c) => c.path === 'torrents/editTracker')!
    expect(Object.fromEntries(post.body)).toEqual({ hash: HASH, url: A, tier: '3' })
  })

  it('reannounces to the selected trackers from the row menu', async () => {
    setApiVersion('2.16.2')
    const calls = fakeServer({ 'torrents/trackers': trackers53, 'torrents/reannounce': () => '' })
    render(() => <DetailsPanel hash={HASH} />)
    openTab(/跟踪器/)
    const grid = await screen.findByRole('grid', { name: '跟踪器列表' })
    fireEvent.mouseDown(rowOf(await within(grid).findByText(A)), { button: 0 })
    fireEvent.mouseDown(rowOf(within(grid).getByText(B)), { button: 0, ctrlKey: true })
    fireEvent.contextMenu(rowOf(within(grid).getByText(B)), { clientX: 10, clientY: 10 })
    const menu = await screen.findByRole('menu', { name: '跟踪器' })
    expect(within(menu).getByRole('menuitem', { name: /强制向所有跟踪器重新汇报/ })).toBeTruthy()
    fireEvent.click(within(menu).getByRole('menuitem', { name: /强制向所选跟踪器重新汇报/ }))
    await waitFor(() => expect(calls.some((c) => c.path === 'torrents/reannounce')).toBe(true))
    const post = calls.find((c) => c.path === 'torrents/reannounce')!
    expect(post.body.get('hashes')).toBe(HASH)
    expect(post.body.get('urls')!.split('|').map(decodeURIComponent)).toEqual([A, B])
  })

  it('does not offer reannouncing to selected trackers of a stopped torrent', async () => {
    setApiVersion('2.16.2')
    live.setSync('torrents', HASH, 'state', 'stoppedDL')
    fakeServer({ 'torrents/trackers': trackers53 })
    render(() => <DetailsPanel hash={HASH} />)
    openTab(/跟踪器/)
    const grid = await screen.findByRole('grid', { name: '跟踪器列表' })
    fireEvent.contextMenu(rowOf(await within(grid).findByText(A)), { clientX: 10, clientY: 10 })
    const menu = await screen.findByRole('menu', { name: '跟踪器' })
    expect(within(menu).getByRole('menuitem', { name: /强制向所选跟踪器重新汇报/ }).getAttribute('aria-disabled')).toBe('true')
  })
})

describe('trackers on qBittorrent 5.0 (Web API 2.11.2)', () => {
  it('has no next-announce column, no endpoint arrows, no tier field and no per-tracker reannounce', async () => {
    setApiVersion('2.11.2')
    const calls = fakeServer({ 'torrents/trackers': trackers50, 'torrents/editTracker': () => '' })
    render(() => <DetailsPanel hash={HASH} />)
    openTab(/跟踪器/)
    const grid = await screen.findByRole('grid', { name: '跟踪器列表' })
    const row = rowOf(await within(grid).findByText(A))
    expect(within(grid).queryByRole('columnheader', { name: '下次汇报' })).toBeNull()
    expect(within(grid).queryByRole('button', { name: '展开' })).toBeNull()

    fireEvent.contextMenu(row, { clientX: 10, clientY: 10 })
    const menu = await screen.findByRole('menu', { name: '跟踪器' })
    expect(within(menu).queryByRole('menuitem', { name: /强制向所选跟踪器重新汇报/ })).toBeNull()
    expect(within(menu).getByRole('menuitem', { name: /^强制重新汇报/ })).toBeTruthy()
    fireEvent.keyDown(menu, { key: 'Escape' })

    fireEvent.click(screen.getByRole('button', { name: '编辑跟踪器 URL…' }))
    const dialog = await screen.findByRole('dialog')
    expect(within(dialog).queryByRole('spinbutton')).toBeNull()
    // Unchanged: nothing is sent (5.0 would answer 409 "New tracker URL already exists").
    fireEvent.click(within(dialog).getByRole('button', { name: '确定' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(calls.some((c) => c.path === 'torrents/editTracker')).toBe(false)

    fireEvent.click(screen.getByRole('button', { name: '编辑跟踪器 URL…' }))
    const again = await screen.findByRole('dialog')
    fireEvent.input(again.querySelector('input')!, { target: { value: 'udp://d.example.org:1/announce' } })
    fireEvent.click(within(again).getByRole('button', { name: '确定' }))
    await waitFor(() => expect(calls.some((c) => c.path === 'torrents/editTracker')).toBe(true))
    const post = calls.find((c) => c.path === 'torrents/editTracker')!
    expect(Object.fromEntries(post.body)).toEqual({ hash: HASH, origUrl: A, newUrl: 'udp://d.example.org:1/announce' })
  })
})

describe('peers on qBittorrent 5.3', () => {
  const peers = {
    rid: 1,
    full_update: true,
    show_flags: true,
    peers: {
      [DEST]: { i2p_dest: DEST, client: 'BiglyBT', peer_id_client: '-BG-', connection: 'I2P', flags: 'D', flags_desc: '', progress: 0.5, relevance: 0, contribution: 0, dl_speed: 0, up_speed: 0, downloaded: 0, uploaded: 0, files: '' },
      '203.0.113.7:6881': {
        ip: '203.0.113.7',
        port: 6881,
        host_name: 'peer.example.net',
        country_code: 'de',
        country: 'Germany',
        client: 'Transmission 4.0',
        connection: 'BT',
        flags: 'D',
        flags_desc: '',
        progress: 0.25,
        relevance: 0,
        contribution: 0.5,
        dl_speed: 0,
        up_speed: 0,
        downloaded: 0,
        uploaded: 0,
        files: 'Sintel/a.mkv\nSintel/b.srt',
      },
    },
  }

  it('shows an I2P peer by its destination, copies it, and cannot ban it', async () => {
    setApiVersion('2.16.2')
    const writeText = vi.fn(async () => {})
    vi.stubGlobal('navigator', { ...navigator, clipboard: { writeText } })
    const calls = fakeServer({ 'sync/torrentPeers': (c) => (c.query.get('rid') === '0' ? peers : { rid: 2 }), 'transfer/banPeers': () => '' })
    render(() => <DetailsPanel hash={HASH} />)
    openTab(/用户/)
    const grid = await screen.findByRole('grid', { name: '用户列表' })
    const i2p = await within(grid).findByText('ukeu3k5o…dnkdq.b32.i2p')
    expect(i2p.closest('[role="gridcell"]')!.getAttribute('title')).toBe(DEST)
    // The host name follows the IP; the files read on one line; the 2.16 contribution has its column.
    expect(within(grid).getByText('peer.example.net')).toBeTruthy()
    expect(within(grid).getByText('Sintel/a.mkv; Sintel/b.srt')).toBeTruthy()
    expect(within(grid).getByRole('columnheader', { name: '贡献' })).toBeTruthy()

    const ban = screen.getByRole('button', { name: '永久封禁用户' }) as HTMLButtonElement
    fireEvent.mouseDown(rowOf(i2p), { button: 0 })
    expect(ban.disabled).toBe(true)
    fireEvent.click(screen.getByRole('button', { name: '复制 IP:端口' }))
    await waitFor(() => expect(writeText).toHaveBeenCalledWith(DEST))

    // With an IP peer in the selection too, only that one is banned.
    fireEvent.mouseDown(rowOf(within(grid).getByText('203.0.113.7')), { button: 0, ctrlKey: true })
    expect(ban.disabled).toBe(false)
    fireEvent.click(ban)
    fireEvent.click(await screen.findByRole('button', { name: '封禁' }))
    await waitFor(() => expect(calls.some((c) => c.path === 'transfer/banPeers')).toBe(true))
    expect(calls.find((c) => c.path === 'transfer/banPeers')!.body.get('peers')).toBe('203.0.113.7:6881')
  })
})

describe('availability on the General tab', () => {
  const props = {
    addition_date: 1_700_000_000,
    comment: '',
    completion_date: -1,
    created_by: '',
    creation_date: 1_690_000_000,
    dl_limit: -1,
    dl_speed: 0,
    dl_speed_avg: 0,
    eta: 100,
    last_seen: -1,
    nb_connections: 2,
    nb_connections_limit: 100,
    peers: 1,
    peers_total: 10,
    piece_size: 1024,
    pieces_have: 2,
    pieces_num: 4,
    reannounce: 60,
    save_path: '/srv/dl',
    seeding_time: 0,
    seeds: 1,
    seeds_total: 9,
    share_ratio: 0,
    time_elapsed: 30,
    total_downloaded: 2048,
    total_downloaded_session: 2048,
    total_size: 4096,
    total_uploaded: 0,
    total_uploaded_session: 0,
    total_wasted: 0,
    up_limit: -1,
    up_speed: 0,
    up_speed_avg: 0,
    availability: 1.75,
    has_metadata: true,
    private: false,
    progress: 0.5,
  }

  it('draws a bar from torrents/pieceAvailability on Web API 2.15.1+, with the average copies', async () => {
    setApiVersion('2.15.1')
    const calls = fakeServer({ 'torrents/properties': () => props, 'torrents/pieceStates': () => [2, 2, 1, 0], 'torrents/pieceAvailability': () => [3, 2, 1, 1] })
    render(() => <DetailsPanel hash={HASH} />)
    expect(await screen.findByText('1.750')).toBeTruthy()
    expect(screen.getByRole('img', { name: '各区块的可用性，平均 1.750' })).toBeTruthy()
    expect(calls.find((c) => c.path === 'torrents/pieceAvailability')!.query.get('hash')).toBe(HASH)
  })

  it('keeps the tab when the availability request fails, and does not ask for it on older servers', async () => {
    setApiVersion('2.15.1')
    fakeServer({ 'torrents/properties': () => props, 'torrents/pieceStates': () => [2, 2, 1, 0], 'torrents/pieceAvailability': () => new Response('', { status: 500 }) })
    const first = render(() => <DetailsPanel hash={HASH} />)
    expect(await screen.findByText('/srv/dl')).toBeTruthy()
    expect(screen.queryByRole('alert')).toBeNull()
    expect(screen.getAllByRole('img')).toHaveLength(1)
    first.unmount()

    clearPollCache()
    setApiVersion('2.11.2')
    const calls = fakeServer({ 'torrents/properties': () => props, 'torrents/pieceStates': () => [2, 2, 1, 0] })
    render(() => <DetailsPanel hash={HASH} />)
    expect(await screen.findByText('/srv/dl')).toBeTruthy()
    expect(screen.getAllByRole('img')).toHaveLength(1)
    expect(calls.some((c) => c.path === 'torrents/pieceAvailability')).toBe(false)
  })
})
