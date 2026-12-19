import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from 'vitest'
import type { Torrent } from '~/api/types'
import type { MenuItem } from '~/ui/Menu'

const m = vi.hoisted(() => {
  const names = [
    'start', 'stop', 'remove', 'setForceStart', 'setAutoManagement', 'toggleSequentialDownload', 'toggleFirstLastPiecePrio',
    'setSuperSeeding', 'recheck', 'reannounce', 'topPrio', 'increasePrio', 'decreasePrio', 'bottomPrio', 'exportTorrent',
    'setLocation',
  ]
  return {
    api: Object.fromEntries(names.map((n) => [n, vi.fn(async () => 'Ok.')])) as Record<string, Mock>,
    state: { torrents: {} as Record<string, Torrent>, server: { queueing: false, use_alt_speed_limits: false, use_subcategories: false } },
    syncNow: vi.fn(async () => {}),
    copyText: vi.fn(async (_s: string) => true),
    toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() },
    confirm: vi.fn(async (_o: unknown) => true),
    saveBlob: vi.fn(),
    prefs: {} as Record<string, unknown>,
  }
})

vi.mock('~/api/torrents', () => m.api)
vi.mock('~/state/sync', () => ({
  sync: m.state,
  subcategoriesOn: () => !!m.state.server.use_subcategories,
  syncNow: m.syncNow,
  torrentByHash: (h: string) => m.state.torrents[h],
  tagList: () => [],
  categoryList: () => [],
}))
vi.mock('~/lib/copytext', () => ({ copyText: m.copyText }))
vi.mock('~/state/qbprefs', () => ({ pref: <T,>(k: string, f: T): T => (m.prefs[k] ?? f) as T }))
vi.mock('~/ui/Toast', () => ({ toast: m.toast }))
vi.mock('~/ui/Dialog', async (orig) => ({ ...(await orig<object>()), confirmDialog: m.confirm }))
vi.mock('~/pages/torrents/dialogs/download', async (orig) => ({ ...(await orig<object>()), saveBlob: m.saveBlob }))

import { ApiError } from '~/api/http'
import { copyValues, modShortcut, startTorrents, torrentMenu } from '~/pages/torrents/actions'

const tor = (hash: string, p: Partial<Torrent> = {}): Torrent =>
  ({
    hash,
    name: `T ${hash}`,
    state: 'downloading',
    force_start: false,
    auto_tmm: false,
    seq_dl: false,
    f_l_piece_prio: false,
    super_seeding: false,
    progress: 0.5,
    magnet_uri: `magnet:?xt=urn:btih:${hash}`,
    infohash_v1: hash,
    infohash_v2: '',
    has_metadata: true,
    ...p,
  }) as Torrent

type Entry = Exclude<MenuItem, { separator: true }>
const item = (items: MenuItem[], id: string): Entry | undefined => items.find((i): i is Entry => !('separator' in i) && i.id === id)
const ids = (items: MenuItem[]) => items.map((i) => ('separator' in i ? '—' : i.id))
const flush = () => new Promise((r) => setTimeout(r, 0))

beforeEach(() => {
  m.state.torrents = { a: tor('a'), b: tor('b', { state: 'stoppedDL', seq_dl: true }), c: tor('c', { progress: 1, state: 'uploading' }) }
  m.state.server.queueing = false
  m.prefs = {}
})
afterEach(() => vi.clearAllMocks())

describe('torrentMenu', () => {
  it('lists the items in qBittorrent order, without queue moves when queueing is off', () => {
    expect(ids(torrentMenu(['a']))).toEqual([
      'start', 'stop', 'force', '—', 'delete', '—', 'location', 'rename', 'category', 'tags', '—',
      'auto_tmm', 'dl_limit', 'ul_limit', 'share', '—', 'seq', 'flp', '—', 'recheck', 'reannounce', '—',
      'copy_name', 'copy_hash', 'copy_magnet', 'export',
    ])
    expect(torrentMenu([])).toEqual([])
    expect(torrentMenu(['gone'])).toEqual([])
  })

  it('adds the queue moves when queueing is on', () => {
    m.state.server.queueing = true
    const items = torrentMenu(['a', 'b'])
    expect(ids(items).slice(ids(items).indexOf('reannounce') + 1, ids(items).indexOf('copy_name'))).toEqual([
      '—', 'queue_top', 'queue_up', 'queue_down', 'queue_bottom', '—',
    ])
  })

  it('enables, disables and checks by the selection', () => {
    const one = torrentMenu(['a'])
    expect(item(one, 'start')?.disabled).toBe(true) // running, not forced
    expect(item(one, 'stop')?.disabled).toBe(false)
    expect(item(one, 'rename')?.disabled).toBe(false)
    expect(item(torrentMenu(['a', 'b']), 'rename')?.disabled).toBe(true)
    expect(item(torrentMenu(['b']), 'stop')?.disabled).toBe(true)
    expect(item(torrentMenu(['a', 'b']), 'start')?.disabled).toBe(false)
    m.state.torrents.e = tor('e', { state: 'missingFiles' })
    expect(item(torrentMenu(['e']), 'start')?.disabled).toBe(false) // Start retries an errored torrent
    expect(item(torrentMenu(['b']), 'seq')?.checked).toBe(true)
    expect(item(torrentMenu(['a', 'b']), 'seq')?.checked).toBe(false)
    // Complete torrents: super seeding instead of the download order.
    const done = torrentMenu(['c'])
    expect(item(done, 'super')).toMatchObject({ checked: false })
    expect(item(done, 'seq')).toBeUndefined()
    // v2 hashes and metadata
    m.state.torrents.a = tor('a', { infohash_v2: 'f'.repeat(64), has_metadata: false })
    const v2 = torrentMenu(['a'])
    expect(item(v2, 'copy_hash_v2')).toBeDefined()
    expect(item(v2, 'copy_hash')?.label).toBe('复制信息哈希值 v1')
    expect(item(v2, 'export')?.disabled).toBe(true)
  })

  it('sets toggles to one value for a mixed selection', async () => {
    item(torrentMenu(['a', 'b']), 'seq')!.onSelect!()
    await flush()
    expect(m.api.toggleSequentialDownload).toHaveBeenCalledWith(['a']) // b is sequential already
    item(torrentMenu(['a', 'b']), 'force')!.onSelect!()
    await flush()
    expect(m.api.setForceStart).toHaveBeenCalledWith(['a', 'b'], true)
    expect(m.syncNow).toHaveBeenCalled()
  })

  it('asks before automatic management and rechecks', async () => {
    m.confirm.mockResolvedValueOnce(false)
    item(torrentMenu(['a']), 'auto_tmm')!.onSelect!()
    await flush()
    expect(m.api.setAutoManagement).not.toHaveBeenCalled()
    item(torrentMenu(['a']), 'recheck')!.onSelect!()
    await flush()
    expect(m.api.recheck).toHaveBeenCalledWith(['a'])
    // Turning it off needs no question.
    m.state.torrents.a = tor('a', { auto_tmm: true })
    item(torrentMenu(['a']), 'auto_tmm')!.onSelect!()
    await flush()
    expect(m.api.setAutoManagement).toHaveBeenCalledWith(['a'], false)
  })

  it('rechecks without asking when the server says not to ask', async () => {
    m.prefs = { confirm_torrent_recheck: false }
    item(torrentMenu(['a']), 'recheck')!.onSelect!()
    await flush()
    expect(m.confirm).not.toHaveBeenCalled()
    expect(m.api.recheck).toHaveBeenCalledWith(['a'])
    // Asked, and declined: nothing is rechecked.
    m.prefs = { confirm_torrent_recheck: true }
    m.confirm.mockResolvedValueOnce(false)
    item(torrentMenu(['b']), 'recheck')!.onSelect!()
    await flush()
    expect(m.confirm).toHaveBeenCalledTimes(1)
    expect(m.api.recheck).toHaveBeenCalledTimes(1)
  })

  it('says when the torrents were reannounced', async () => {
    item(torrentMenu(['a', 'b']), 'reannounce')!.onSelect!()
    await flush()
    expect(m.api.reannounce).toHaveBeenCalledWith(['a', 'b'])
    expect(m.toast.success).toHaveBeenCalledWith('已向跟踪器重新汇报')
    m.api.reannounce.mockRejectedValueOnce(new ApiError(0, 'down'))
    item(torrentMenu(['a']), 'reannounce')!.onSelect!()
    await flush()
    expect(m.toast.success).toHaveBeenCalledTimes(1)
    expect(m.toast.error).toHaveBeenCalledTimes(1)
  })

  it("shows the torrent list's keys", () => {
    const items = torrentMenu(['a'])
    expect(item(items, 'delete')?.shortcut).toBe('Del')
    expect(item(items, 'rename')?.shortcut).toBe('F2')
    expect(item(items, 'copy_name')?.shortcut).toMatch(/^(⌘C|Ctrl\+C)$/)
    expect(modShortcut('C', 'MacIntel')).toBe('⌘C')
    expect(modShortcut('C', 'macOS')).toBe('⌘C')
    expect(modShortcut('C', 'iPad')).toBe('⌘C')
    expect(modShortcut('C', 'Win32')).toBe('Ctrl+C')
    expect(modShortcut('C', 'Linux x86_64')).toBe('Ctrl+C')
  })

  it('moves in the queue', async () => {
    m.state.server.queueing = true
    for (const [id, fn] of [['queue_top', 'topPrio'], ['queue_up', 'increasePrio'], ['queue_down', 'decreasePrio'], ['queue_bottom', 'bottomPrio']]) {
      item(torrentMenu(['a', 'c']), id!)!.onSelect!()
      await flush()
      expect(m.api[fn!]).toHaveBeenCalledWith(['a', 'c'])
    }
  })

  it('copies names, hashes and magnets one per line', async () => {
    item(torrentMenu(['a', 'b']), 'copy_magnet')!.onSelect!()
    await flush()
    expect(m.copyText).toHaveBeenCalledWith('magnet:?xt=urn:btih:a\nmagnet:?xt=urn:btih:b')
    expect(m.toast.success).toHaveBeenCalledWith('已复制')
    expect(copyValues([tor('x', { infohash_v1: '', infohash_v2: 'v2' })], 'hash_v1')).toEqual([])
    expect(copyValues([tor('x', { infohash_v1: '' })], 'hash_v1')).toEqual(['x']) // older servers: the hash is the v1 hash
  })

  it('exports each .torrent through the browser', async () => {
    m.api.exportTorrent.mockResolvedValue(new Blob(['d']))
    m.state.torrents.b = tor('b', { name: 'a/b:c' })
    item(torrentMenu(['a', 'b']), 'export')!.onSelect!()
    await vi.waitFor(() => expect(m.saveBlob).toHaveBeenCalledTimes(2))
    expect(m.saveBlob.mock.calls.map((c) => c[1])).toEqual(['T a.torrent', 'a_b_c.torrent'])
  })

  it('reports a failure as a toast, but not a 403 (the sign-in page takes over)', async () => {
    m.api.start.mockRejectedValueOnce(new ApiError(0, 'down'))
    await startTorrents(['b'])
    expect(m.toast.error).toHaveBeenCalledWith('操作失败：无法连接到 qBittorrent')
    m.api.start.mockRejectedValueOnce(new ApiError(403, 'Forbidden'))
    await startTorrents(['b'])
    expect(m.toast.error).toHaveBeenCalledTimes(1)
    expect(m.syncNow).not.toHaveBeenCalled()
  })

  it("offers the other torrents' folders to move to, then 自定义…", () => {
    m.state.torrents = {
      a: tor('a', { save_path: '/dl/tv' }),
      b: tor('b', { save_path: '/dl/tv/' }),
      c: tor('c', { save_path: '/dl/movies' }),
      d: tor('d', { save_path: '/mnt/archive' }),
    }
    const sub = (hashes: string[]) => ids(item(torrentMenu(hashes), 'location')!.submenu!)
    expect(item(torrentMenu(['a']), 'location')?.onSelect).toBeUndefined()
    expect(sub(['a', 'b'])).toEqual(['location:/dl/movies', 'location:/mnt/archive', '—', 'location_custom'])
    // A selection in several folders may go to any of them.
    expect(sub(['a', 'c'])).toEqual(['location:/dl/movies', 'location:/dl/tv', 'location:/mnt/archive', '—', 'location_custom'])
    // All in one folder: only 自定义….
    m.state.torrents = { a: tor('a', { save_path: '/dl' }) }
    expect(sub(['a'])).toEqual(['location_custom'])
  })

  it('moves to a folder of the submenu at once', async () => {
    m.state.torrents = { a: tor('a', { save_path: '/dl/tv' }), b: tor('b', { save_path: '/dl/movies' }) }
    const sub = item(torrentMenu(['a']), 'location')!.submenu!
    item(sub, 'location:/dl/movies')!.onSelect!()
    await flush()
    expect(m.api.setLocation).toHaveBeenCalledWith(['a'], '/dl/movies')
    expect(m.syncNow).toHaveBeenCalled()
  })
})
