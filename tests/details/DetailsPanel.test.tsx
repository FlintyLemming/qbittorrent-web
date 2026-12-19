import { fireEvent, render, screen, waitFor, within } from '@solidjs/testing-library'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import type { TorrentFile } from '~/api/types'
import { DetailsPanel } from '~/pages/torrents/details/DetailsPanel'
import { clearPollCache } from '~/pages/torrents/details/poller'
import { fakeServer } from './fakeServer'

const HASH = 'abcdef0123456789abcdef0123456789abcdef01'

const files: TorrentFile[] = [
  { index: 0, name: 'Debian/disc1.iso', size: 3000, progress: 1, priority: 1, availability: 1, piece_range: [0, 2] },
  { index: 1, name: 'Debian/disc2.iso', size: 3000, progress: 0.5, priority: 6, availability: 0.5, piece_range: [3, 5] },
  { index: 2, name: 'Debian/extras/notes.txt', size: 10, progress: 0, priority: 0, availability: -1, piece_range: [6, 6] },
]

const props = {
  addition_date: 1_700_000_000,
  comment: 'Official image: https://www.debian.org/CD/',
  completion_date: -1,
  created_by: 'mktorrent',
  creation_date: 1_690_000_000,
  dl_limit: -1,
  dl_speed: 0,
  dl_speed_avg: 0,
  eta: 8640000,
  infohash_v1: HASH,
  infohash_v2: '',
  last_seen: -1,
  nb_connections: 2,
  nb_connections_limit: 100,
  peers: 1,
  peers_total: 10,
  piece_size: 1024,
  pieces_have: 3,
  pieces_num: 7,
  reannounce: 60,
  save_path: '/srv/dl',
  seeding_time: 0,
  seeds: 1,
  seeds_total: 9,
  share_ratio: 0,
  time_elapsed: 30,
  total_downloaded: 4500,
  total_downloaded_session: 4500,
  total_size: 6010,
  total_uploaded: 0,
  total_uploaded_session: 0,
  total_wasted: 0,
  up_limit: -1,
  up_speed: 0,
  up_speed_avg: 0,
}

beforeAll(() => {
  // jsdom has no canvas; the pieces bar draws nothing there.
  HTMLCanvasElement.prototype.getContext = (() => null) as typeof HTMLCanvasElement.prototype.getContext
})

beforeEach(() => {
  localStorage.clear()
  clearPollCache()
})

afterEach(() => {
  vi.unstubAllGlobals()
  document.body.innerHTML = ''
})

const openTab = (name: RegExp) => fireEvent.click(screen.getByRole('tab', { name }))

describe('DetailsPanel', () => {
  it('shows the General tab with properties, a copyable hash and a clickable comment link', async () => {
    fakeServer({
      'torrents/properties': () => props,
      'torrents/pieceStates': () => [2, 2, 2, 1, 0, 0, 0],
    })
    const onClose = vi.fn()
    render(() => <DetailsPanel hash={HASH} onClose={onClose} />)
    expect(screen.getByRole('tab', { name: /常规/ }).getAttribute('aria-selected')).toBe('true')
    expect(await screen.findByText(HASH)).toBeTruthy()
    expect(screen.getByText('mktorrent')).toBeTruthy()
    const link = screen.getByRole('link', { name: 'https://www.debian.org/CD/' })
    expect(link.getAttribute('rel')).toBe('noopener noreferrer')
    expect(link.getAttribute('target')).toBe('_blank')
    expect(screen.getByRole('img').getAttribute('aria-label')).toContain('7')
    expect(screen.getByRole('button', { name: /复制信息哈希值 v1/ })).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: '关闭详细信息' }))
    expect(onClose).toHaveBeenCalled()
  })

  it('lists trackers with DHT / PeX / LSD first and removes the selected one after confirming', async () => {
    let list = [
      { url: 'udp://tracker.example.org:1337/announce', tier: 0, status: 2, num_peers: 5, num_seeds: 3, num_leeches: 2, num_downloaded: 40, msg: '' },
      { url: '** [DHT] **', tier: '', status: 2, num_peers: 9, num_seeds: 0, num_leeches: 0, num_downloaded: -1, msg: '' },
      { url: 'https://t2.example.org/announce', tier: 1, status: 4, num_peers: 0, num_seeds: 0, num_leeches: 0, num_downloaded: 0, msg: 'timed out' },
    ]
    const calls = fakeServer({
      'torrents/trackers': () => list,
      'torrents/removeTrackers': (c) => {
        list = list.filter((t) => t.url !== c.body.get('urls'))
        return ''
      },
    })
    render(() => <DetailsPanel hash={HASH} />)
    openTab(/跟踪器/)
    const grid = await screen.findByRole('grid', { name: '跟踪器列表' })
    await within(grid).findByText('timed out')
    const rows = within(grid).getAllByRole('row').slice(1)
    expect(rows.map((r) => r.getAttribute('data-key'))).toEqual(['** [DHT] **', list[0]!.url, list[2]!.url])
    expect(within(rows[2]!).getByText('未工作')).toBeTruthy()

    fireEvent.mouseDown(rows[2]!, { button: 0 })
    const remove = screen.getByRole('button', { name: '移除跟踪器' }) as HTMLButtonElement
    expect(remove.disabled).toBe(false)
    fireEvent.click(remove)
    fireEvent.click(await screen.findByRole('button', { name: '移除' }))
    await waitFor(() => expect(within(grid).queryByText('timed out')).toBeNull())
    const post = calls.find((c) => c.path === 'torrents/removeTrackers')!
    expect(post.body.get('hash')).toBe(HASH)
    expect(post.body.get('urls')).toBe('https://t2.example.org/announce')
  })

  it('cannot edit or remove the DHT row', async () => {
    fakeServer({
      'torrents/trackers': () => [{ url: '** [DHT] **', tier: '', status: 0, num_peers: 0, num_seeds: 0, num_leeches: 0, num_downloaded: -1, msg: '' }],
    })
    render(() => <DetailsPanel hash={HASH} />)
    openTab(/跟踪器/)
    const grid = await screen.findByRole('grid', { name: '跟踪器列表' })
    const row = (await within(grid).findByText('DHT')).closest('[role="row"]')!
    fireEvent.mouseDown(row, { button: 0 })
    expect((screen.getByRole('button', { name: '移除跟踪器' }) as HTMLButtonElement).disabled).toBe(true)
    expect((screen.getByRole('button', { name: '编辑跟踪器 URL…' }) as HTMLButtonElement).disabled).toBe(true)
  })

  it('builds the content tree and sets priorities from the check box, the select and the selection menu', async () => {
    const calls = fakeServer({
      'torrents/files': () => files,
      'torrents/filePrio': () => '',
    })
    render(() => <DetailsPanel hash={HASH} />)
    openTab(/内容/)
    const grid = await screen.findByRole('grid', { name: '文件列表' })
    await within(grid).findByText('disc1.iso')
    // The top folder opens by itself; extras stays closed.
    expect(within(grid).queryByText('notes.txt')).toBeNull()
    const extras = within(grid).getByText('extras').closest('[role="row"]')!
    fireEvent.click(within(extras as HTMLElement).getByRole('button', { name: '展开' }))
    await within(grid).findByText('notes.txt')

    // Folder Debian: some files wanted → its box is indeterminate; checking it downloads only the skipped file.
    const debian = within(grid).getByText('Debian').closest('[role="row"]') as HTMLElement
    const box = within(debian).getByRole('checkbox', { name: '下载“Debian”' }) as HTMLInputElement
    expect(box.indeterminate).toBe(true)
    fireEvent.click(box)
    await waitFor(() => expect(calls.some((c) => c.path === 'torrents/filePrio')).toBe(true))
    let post = calls.filter((c) => c.path === 'torrents/filePrio').at(-1)!
    expect(post.body.get('id')).toBe('2')
    expect(post.body.get('priority')).toBe('1')

    // The folder's select reads 混合 and sets every file under it.
    const select = within(debian).getByRole('combobox', { name: '“Debian”的优先级' }) as HTMLSelectElement
    expect(select.value).toBe('mixed')
    fireEvent.change(select, { target: { value: '7' } })
    await waitFor(() => expect(calls.filter((c) => c.path === 'torrents/filePrio')).toHaveLength(2))
    post = calls.filter((c) => c.path === 'torrents/filePrio').at(-1)!
    expect(post.body.get('id')).toBe('0|1|2')
    expect(post.body.get('priority')).toBe('7')

    // Multi-select two files, then 不下载 from the priority menu.
    const d1 = within(grid).getByText('disc1.iso').closest('[role="row"]') as HTMLElement
    const d2 = within(grid).getByText('disc2.iso').closest('[role="row"]') as HTMLElement
    fireEvent.mouseDown(d1, { button: 0 })
    fireEvent.mouseDown(d2, { button: 0, ctrlKey: true })
    fireEvent.click(screen.getByRole('button', { name: '设置所选项的优先级' }))
    fireEvent.click(await screen.findByRole('menuitemradio', { name: '不下载' }))
    await waitFor(() => expect(calls.filter((c) => c.path === 'torrents/filePrio')).toHaveLength(3))
    post = calls.filter((c) => c.path === 'torrents/filePrio').at(-1)!
    expect(post.body.get('id')).toBe('0|1')
    expect(post.body.get('priority')).toBe('0')
  })

  it('filters the content by name and says when nothing matches', async () => {
    fakeServer({ 'torrents/files': () => files })
    render(() => <DetailsPanel hash={HASH} />)
    openTab(/内容/)
    const grid = await screen.findByRole('grid', { name: '文件列表' })
    await within(grid).findByText('disc1.iso')
    const filter = screen.getByRole('searchbox', { name: '筛选文件' })
    fireEvent.input(filter, { target: { value: 'notes' } })
    await within(grid).findByText('notes.txt')
    expect(within(grid).queryByText('disc1.iso')).toBeNull()
    fireEvent.input(filter, { target: { value: 'zzz' } })
    expect(await within(grid).findByText('没有匹配的文件')).toBeTruthy()
  })

  it('renames a file through the dialog, checking the name first', async () => {
    const calls = fakeServer({ 'torrents/files': () => files, 'torrents/renameFile': () => '' })
    render(() => <DetailsPanel hash={HASH} />)
    openTab(/内容/)
    const grid = await screen.findByRole('grid', { name: '文件列表' })
    const row = (await within(grid).findByText('disc2.iso')).closest('[role="row"]') as HTMLElement
    fireEvent.mouseDown(row, { button: 0 })
    fireEvent.click(screen.getByRole('button', { name: '重命名…' }))
    const input = (await screen.findByRole('dialog')).querySelector('input') as HTMLInputElement
    expect(input.value).toBe('disc2.iso')
    fireEvent.input(input, { target: { value: 'disc1.iso' } })
    fireEvent.click(screen.getByRole('button', { name: '重命名' }))
    expect(await screen.findByText('已存在同名的文件或文件夹')).toBeTruthy()
    fireEvent.input(input, { target: { value: 'second.iso' } })
    fireEvent.click(screen.getByRole('button', { name: '重命名' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    const post = calls.find((c) => c.path === 'torrents/renameFile')!
    expect(post.body.get('oldPath')).toBe('Debian/disc2.iso')
    expect(post.body.get('newPath')).toBe('Debian/second.iso')
  })

  it('opens the row menu at the pointer and from the Menu key, with the keys that work', async () => {
    fakeServer({
      'torrents/trackers': () => [
        { url: 'udp://tracker.example.org:1337/announce', tier: 0, status: 2, num_peers: 5, num_seeds: 3, num_leeches: 2, num_downloaded: 40, msg: 'fine' },
      ],
    })
    render(() => <DetailsPanel hash={HASH} />)
    openTab(/跟踪器/)
    const grid = await screen.findByRole('grid', { name: '跟踪器列表' })
    const row = (await within(grid).findByText('fine')).closest('[role="row"]') as HTMLElement
    fireEvent.contextMenu(row, { clientX: 40, clientY: 50 })
    let menu = await screen.findByRole('menu', { name: '跟踪器' })
    expect(row.getAttribute('aria-selected')).toBe('true')
    const hint = (name: RegExp) => within(menu).getByRole('menuitem', { name }).querySelector('.menu-key')?.textContent
    expect(hint(/移除跟踪器/)).toBe('Del')
    expect(hint(/编辑跟踪器 URL/)).toBe('F2')
    expect(hint(/复制跟踪器 URL/)).toMatch(/^(⌘C|Ctrl\+C)$/)
    expect(menu.getAttribute('aria-activedescendant')).toBeNull()
    fireEvent.keyDown(menu, { key: 'Escape' })
    expect(screen.queryByRole('menu')).toBeNull()

    // The Menu key: the same menu, its first item highlighted.
    fireEvent.keyDown(grid, { key: 'ContextMenu' })
    menu = await screen.findByRole('menu', { name: '跟踪器' })
    expect(menu.getAttribute('aria-activedescendant')).toBeTruthy()
    fireEvent.keyDown(menu, { key: 'Escape' })
  })

  it('selects every row with Ctrl+A, on a non-Latin keyboard layout too', async () => {
    fakeServer({
      'torrents/trackers': () => [
        { url: 'udp://a.example.org:1/announce', tier: 0, status: 2, num_peers: 0, num_seeds: 0, num_leeches: 0, num_downloaded: 0, msg: 'a' },
        { url: 'udp://b.example.org:1/announce', tier: 0, status: 2, num_peers: 0, num_seeds: 0, num_leeches: 0, num_downloaded: 0, msg: 'b' },
      ],
    })
    render(() => <DetailsPanel hash={HASH} />)
    openTab(/跟踪器/)
    const grid = await screen.findByRole('grid', { name: '跟踪器列表' })
    await within(grid).findByText('b')
    const rows = () => within(grid).getAllByRole('row').slice(1)
    fireEvent.keyDown(grid, { key: 'ф', code: 'KeyA', ctrlKey: true })
    expect(rows().map((r) => r.getAttribute('aria-selected'))).toEqual(['true', 'true'])
    fireEvent.keyDown(grid, { key: 'Escape' })
    expect(rows().map((r) => r.getAttribute('aria-selected'))).toEqual(['false', 'false'])
  })

  it('keeps the rename dialog open with the server’s reason when the rename is refused', async () => {
    const calls = fakeServer({
      'torrents/files': () => files,
      'torrents/renameFile': () => new Response('Invalid path', { status: 409 }),
    })
    render(() => <DetailsPanel hash={HASH} />)
    openTab(/内容/)
    const grid = await screen.findByRole('grid', { name: '文件列表' })
    const row = (await within(grid).findByText('disc2.iso')).closest('[role="row"]') as HTMLElement
    fireEvent.mouseDown(row, { button: 0 })
    fireEvent.keyDown(grid, { key: 'F2' })
    const dialog = await screen.findByRole('dialog')
    expect(within(dialog).getByText('新名称')).toBeTruthy()
    const input = dialog.querySelector('input') as HTMLInputElement
    fireEvent.input(input, { target: { value: 'other.iso' } })
    fireEvent.click(within(dialog).getByRole('button', { name: '重命名' }))
    expect(await within(dialog).findByText('Invalid path')).toBeTruthy()
    expect(screen.getByRole('dialog')).toBe(dialog)
    expect(input.value).toBe('other.iso')
    expect(calls.filter((c) => c.path === 'torrents/renameFile')).toHaveLength(1)
  })

  it('shows the server’s reason in the dialog when adding trackers fails', async () => {
    fakeServer({
      'torrents/trackers': () => [],
      'torrents/addTrackers': () => new Response('Torrent hash was not found', { status: 404 }),
    })
    render(() => <DetailsPanel hash={HASH} />)
    openTab(/跟踪器/)
    expect(await screen.findByText('没有跟踪器')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: '添加' }))
    const dialog = await screen.findByRole('dialog')
    const ta = dialog.querySelector('textarea')!
    fireEvent.input(ta, { target: { value: 'not a url' } })
    fireEvent.click(within(dialog).getByRole('button', { name: '添加' }))
    expect(await within(dialog).findByText(/不是有效的跟踪器 URL/)).toBeTruthy()
    fireEvent.input(ta, { target: { value: 'udp://tracker.example.org:1337/announce' } })
    fireEvent.click(within(dialog).getByRole('button', { name: '添加' }))
    expect(await within(dialog).findByText('Torrent hash was not found')).toBeTruthy()
  })

  it('merges peers by rid and bans the selected peer after confirming', async () => {
    const calls = fakeServer({
      'sync/torrentPeers': (c) =>
        c.query.get('rid') === '0'
          ? {
              rid: 1,
              full_update: true,
              show_flags: true,
              peers: {
                '203.0.113.7:6881': { ip: '203.0.113.7', port: 6881, client: 'Transmission 4.0', country_code: 'de', country: 'Germany', connection: 'BT', flags: 'D', flags_desc: 'D = downloading', progress: 0.5, relevance: 0, dl_speed: 0, up_speed: 0, downloaded: 0, uploaded: 0, files: '' },
                '[2001:db8::1]:51413': { ip: '2001:db8::1', port: 51413, client: 'qBittorrent 5.0', connection: 'μTP', flags: '', flags_desc: '', progress: 1, relevance: 0, dl_speed: 0, up_speed: 0, downloaded: 0, uploaded: 0, files: '' },
              },
            }
          : { rid: 2, peers: { '203.0.113.7:6881': { client: 'Transmission 4.1' } }, peers_removed: ['[2001:db8::1]:51413'] },
      'transfer/banPeers': () => '',
    })
    render(() => <DetailsPanel hash={HASH} />)
    openTab(/用户/)
    const grid = await screen.findByRole('grid', { name: '用户列表' })
    const row = (await within(grid).findByText('203.0.113.7')).closest('[role="row"]') as HTMLElement
    expect(within(grid).getByText('🇩🇪')).toBeTruthy()
    fireEvent.mouseDown(row, { button: 0 })
    fireEvent.click(screen.getByRole('button', { name: '永久封禁用户' }))
    fireEvent.click(await screen.findByRole('button', { name: '封禁' }))
    await within(grid).findByText('Transmission 4.1')
    expect(within(grid).queryByText('2001:db8::1')).toBeNull()
    const ban = calls.find((c) => c.path === 'transfer/banPeers')!
    expect(ban.body.get('peers')).toBe('203.0.113.7:6881')
    const peerCalls = calls.filter((c) => c.path === 'sync/torrentPeers')
    expect(peerCalls.map((c) => c.query.get('rid'))).toEqual(['0', '1'])
  })

  it('waits for metadata before listing files', async () => {
    fakeServer({ 'torrents/files': () => [] })
    const { sync } = await import('~/state/sync')
    void sync
    render(() => <DetailsPanel hash={HASH} />)
    openTab(/内容/)
    expect(await screen.findByText('没有文件')).toBeTruthy()
  })
})
