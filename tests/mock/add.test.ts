// @vitest-environment node
import { createHash } from 'node:crypto'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { bencode, decodeTorrent, type BDict } from '../../mock/bencode'
import { API_5_0 } from '../../mock/version'
import { startMock, type Harness } from './harness'

type Info = Record<string, unknown> & { hash: string; name: string; state: string }

let h: Harness
// qBittorrent 5.0's answers ("Ok." / "Fails."); webapi216.test.ts has 5.3's.
beforeEach(async () => {
  h = await startMock({ api: API_5_0 })
  await h.login()
})
afterEach(() => h.close())

const byName = async (name: string): Promise<Info | undefined> => (await h.get('torrents/info')).json<Info[]>().find((t) => t.name === name)

function torrentFile(name: string, extra: BDict = {}): { bytes: Uint8Array<ArrayBuffer>; hash: string } {
  const info: BDict = {
    name,
    'piece length': 16384,
    files: [
      { length: 100_000, path: ['a.bin'] },
      { length: 2_000, path: ['sub', 'b.txt'] },
    ],
    pieces: new Uint8Array(20 * 7),
    ...extra,
  }
  const bytes = bencode({ announce: 'udp://tracker.example.org:1337/announce', comment: 'made in a test', 'created by': 'vitest', info })
  return { bytes, hash: createHash('sha1').update(bencode(info)).digest('hex') }
}

describe('torrents/add', () => {
  it('adds a magnet that gets its metadata a few seconds later', async () => {
    const hash = '1'.repeat(40)
    const magnet = `magnet:?xt=urn:btih:${hash}&dn=Big+Buck+Bunny+1080p&tr=udp%3A%2F%2Ftracker.opentrackr.org%3A1337%2Fannounce`
    // To the top of the queue, or it would wait behind the active downloads (queuedDL).
    const r = await h.post('torrents/add', { urls: magnet, addToTopOfQueue: true })
    expect(r.text).toBe('Ok.')
    h.advance(500)
    let t = (await h.get('torrents/info', { hashes: hash })).json<Info[]>()[0]!
    expect(t).toMatchObject({ name: 'Big Buck Bunny 1080p', state: 'metaDL', has_metadata: false })
    expect(t.tracker).toBe('udp://tracker.opentrackr.org:1337/announce')
    h.advance(15_000)
    t = (await h.get('torrents/info', { hashes: hash })).json<Info[]>()[0]!
    expect(t.has_metadata).toBe(true)
    expect(Number(t.size)).toBeGreaterThan(0)
    expect((await h.get('torrents/files', { hash })).json<unknown[]>().length).toBeGreaterThan(0)
    const log = (await h.get('log/main')).json<{ message: string }[]>()
    expect(log.some((e) => e.message === 'Added new torrent. Torrent: "Big Buck Bunny 1080p"')).toBe(true)
  })

  it('accepts bare and base32 info-hashes and rejects junk', async () => {
    expect((await h.post('torrents/add', { urls: 'not a link' })).text).toBe('Fails.')
    expect((await h.post('torrents/add', { urls: '' })).text).toBe('Fails.')
    expect((await h.post('torrents/add', { urls: 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567' })).text).toBe('Ok.')
    expect(h.world.torrents.has('00443214c74254b635cf84653a56d7c675be77df')).toBe(true)
    expect((await h.post('torrents/add', { urls: '2'.repeat(40) })).text).toBe('Ok.')
    // The same magnet again is a duplicate.
    expect((await h.post('torrents/add', { urls: '2'.repeat(40) })).text).toBe('Fails.')
  })

  it('adds a URL with the options, creating the category and tags', async () => {
    const r = await h.post('torrents/add', {
      urls: 'https://distrowatch.com/dwres/torrents/MX-23.4_x64.iso.torrent',
      category: 'Linux/MX',
      tags: 'iso,new-tag',
      savepath: '/mnt/usb',
      autoTMM: false,
      stopped: true,
      sequentialDownload: true,
      addToTopOfQueue: true,
    })
    expect(r.text).toBe('Ok.')
    const t = (await byName('MX-23.4_x64.iso'))!
    expect(t).toMatchObject({ category: 'Linux/MX', tags: 'iso, new-tag', save_path: '/mnt/usb', state: 'stoppedDL', seq_dl: true, auto_tmm: false, priority: 1 })
    const cats = (await h.get('torrents/categories')).json<Record<string, unknown>>()
    expect(Object.keys(cats)).toContain('Linux/MX')
    expect((await h.get('torrents/tags')).json<string[]>()).toContain('new-tag')
  })

  it('uploads .torrent files as multipart, honouring rename, layout and skip_checking', async () => {
    const { bytes, hash } = torrentFile('My Test Data')
    const form = new FormData()
    form.append('torrents', new Blob([bytes]), 'whatever.torrent')
    form.append('category', 'Datasets')
    form.append('autoTMM', 'true')
    form.append('skip_checking', 'true')
    form.append('contentLayout', 'NoSubfolder')
    form.append('rename', 'Renamed data')
    expect((await h.postForm('torrents/add', form)).text).toBe('Ok.')
    h.advance(1000)
    const t = (await h.get('torrents/info', { hashes: hash })).json<Info[]>()[0]!
    expect(t).toMatchObject({ name: 'Renamed data', category: 'Datasets', save_path: '/data/datasets', progress: 1, total_size: 102_000 })
    expect(['uploading', 'stalledUP']).toContain(t.state)
    const files = (await h.get('torrents/files', { hash })).json<{ name: string }[]>().map((f) => f.name)
    expect(files).toEqual(['a.bin', 'sub/b.txt'])
    const p = (await h.get('torrents/properties', { hash })).json<Record<string, unknown>>()
    expect(p).toMatchObject({ comment: 'made in a test', created_by: 'vitest', piece_size: 16384 })
    // Its export carries the uploaded info dictionary unchanged.
    const exported = await fetch(`${h.base}torrents/export?hash=${hash}`, { headers: { Cookie: h.cookie() } })
    const raw = decodeTorrent(new Uint8Array(await exported.arrayBuffer()))
    expect(createHash('sha1').update(raw.infoBytes).digest('hex')).toBe(hash)
  })

  it('answers 415 for a file that is not a torrent, and "Fails." for a duplicate', async () => {
    const bad = new FormData()
    bad.append('torrents', new Blob(['this is not bencode']), 'broken.torrent')
    const r = await h.postForm('torrents/add', bad)
    expect(r.status).toBe(415)
    expect(r.text).toBe("Error: 'broken.torrent' is not a valid torrent file.")
    const { bytes } = torrentFile('Twice')
    const once = new FormData()
    once.append('torrents', new Blob([bytes]), 'twice.torrent')
    expect((await h.postForm('torrents/add', once)).text).toBe('Ok.')
    const again = new FormData()
    again.append('torrents', new Blob([bytes]), 'twice.torrent')
    expect((await h.postForm('torrents/add', again)).text).toBe('Fails.')
    const log = (await h.get('log/main', { normal: false, info: false, critical: false })).json<{ message: string; type: number }[]>()
    expect(log.some((e) => e.type === 4 && e.message.startsWith('Detected an attempt to add a duplicate torrent'))).toBe(true)
  })

  it('adds stopped by default when the preference says so', async () => {
    await h.post('app/setPreferences', { json: JSON.stringify({ add_stopped_enabled: true }) })
    await h.post('torrents/add', { urls: '3'.repeat(40) })
    expect((await h.get('torrents/info', { hashes: '3'.repeat(40) })).json<Info[]>()[0]!.state).toBe('stoppedDL')
  })
})
