// @vitest-environment node
// Details where the mock must answer exactly as qBittorrent 5.0 (or 5.1) does, checked against its source.
import { afterEach, describe, expect, it } from 'vitest'
import { bencode, type BDict } from '../../mock/bencode'
import { API_5_0 } from '../../mock/version'
import { startMock, type Harness } from './harness'

type Info = Record<string, unknown> & { hash: string; name: string; state: string }
type Main = { rid: number; full_update?: boolean; categories?: Record<string, Record<string, unknown>>; torrents?: Record<string, unknown> }

let h: Harness
afterEach(() => h?.close())

async function start(api = API_5_0): Promise<Harness> {
  h = await startMock({ api })
  await h.login()
  return h
}

const hashOf = (name: string): string => [...h.world.torrents.values()].find((t) => t.name === name)!.hash
const info = async (hash: string): Promise<Info> => (await h.get('torrents/info', { hashes: hash })).json<Info[]>()[0]!
const main = async (rid: number): Promise<Main> => (await h.get('sync/maindata', { rid })).json<Main>()

function torrentBytes(info: BDict): Uint8Array<ArrayBuffer> {
  return bencode({ announce: 'udp://tracker.example.org:1337/announce', info: { 'piece length': 16384, pieces: new Uint8Array(20), ...info } })
}

describe('sync/maindata', () => {
  it('sends only the changed fields of an edited category', async () => {
    await start()
    const { rid } = await main(0)
    await h.post('torrents/editCategory', { category: 'Movies', savePath: '/media/Films' })
    const d = await main(rid)
    expect(d.categories).toEqual({ Movies: { savePath: '/media/Films' } })
  })

  it('keeps each session its own rids, so other tabs polling do not force full updates', async () => {
    await start()
    const a = h.cookie()
    const first = await main(0)
    // Another session polls many times meanwhile.
    h.dropCookie()
    await h.login()
    const b = h.cookie()
    let rid = 0
    for (let i = 0; i < 20; i++) rid = (await main(rid)).rid
    expect((await main(first.rid)).full_update).toBe(true)
    // Back in the first session its rid is still known.
    const res = await fetch(`${h.base}sync/maindata?rid=${first.rid}`, { headers: { Cookie: a } })
    expect(((await res.json()) as Main).full_update).toBeUndefined()
    expect(a).not.toBe(b)
  })
})

describe('torrent fields', () => {
  it('reports private as null and no content path until a magnet has metadata', async () => {
    await start()
    const meta = await info(hashOf('openSUSE-Tumbleweed-DVD-x86_64-Snapshot20241211-Media.iso'))
    expect(meta).toMatchObject({ has_metadata: false, private: null, content_path: '', root_path: '' })
    const p = (await h.get('torrents/properties', { hash: meta.hash })).json<Record<string, unknown>>()
    expect(p).toMatchObject({ private: null, is_private: false, has_metadata: false })
    const nin = await info(hashOf('Nine Inch Nails - Ghosts I-IV (2008) [FLAC]'))
    expect(nin.private).toBe(true)
  })

  it('gives content_path and root_path for one file, a root folder, and no root folder', async () => {
    await start()
    const single = await info(hashOf('ubuntu-24.04.1-desktop-amd64.iso'))
    expect(single.content_path).toBe(`${String(single.save_path)}/ubuntu-24.04.1-desktop-amd64.iso`)
    expect(single.root_path).toBe('')
    const folder = await info(hashOf('Sintel'))
    expect(folder.content_path).toBe(`${String(folder.save_path)}/Sintel`)
    expect(folder.root_path).toBe(folder.content_path)
    // A multi-file torrent added without its root folder: the content is the save path itself.
    const form = new FormData()
    form.append('torrents', new Blob([torrentBytes({ name: 'Flat', files: [{ length: 10, path: ['a.txt'] }, { length: 20, path: ['b.txt'] }] })]), 'flat.torrent')
    form.append('contentLayout', 'NoSubfolder')
    form.append('savepath', '/data/flat')
    form.append('skip_checking', 'true')
    expect((await h.postForm('torrents/add', form)).text).toBe('Ok.')
    const flat = (await h.get('torrents/info')).json<Info[]>().find((t) => t.name === 'Flat')!
    expect(flat).toMatchObject({ save_path: '/data/flat', content_path: '/data/flat', root_path: '' })
  })

  it('shows DHT/PeX/LSD as working even for a stopped torrent, with num_peers 0', async () => {
    await start()
    const rows = (await h.get('torrents/trackers', { hash: hashOf('debian-12.8.0-amd64-DVD-1.iso') })).json<Record<string, unknown>[]>().slice(0, 3)
    for (const r of rows) expect(r).toMatchObject({ status: 2, tier: -1, num_peers: 0, num_downloaded: 0, msg: '' })
  })

  it('averages speeds over the time spent and says -1 before there is any', async () => {
    await start()
    const ubuntu = (await h.get('torrents/properties', { hash: hashOf('ubuntu-24.04.1-desktop-amd64.iso') })).json<Record<string, number>>()
    expect(ubuntu.dl_speed_avg).toBeGreaterThan(0)
    await h.post('torrents/add', { urls: '6'.repeat(40), stopped: true })
    const fresh = (await h.get('torrents/properties', { hash: '6'.repeat(40) })).json<Record<string, number>>()
    expect(fresh).toMatchObject({ dl_speed_avg: -1, up_speed_avg: -1 })
  })

  it('names a .torrent with a Unicode name from its info dictionary, not the upload', async () => {
    await start()
    const form = new FormData()
    form.append('torrents', new Blob([torrentBytes({ name: 'Fête 中文 ✓.mkv', length: 4096 })]), '种子 file.torrent')
    expect((await h.postForm('torrents/add', form)).text).toBe('Ok.')
    expect((await h.get('torrents/info')).json<Info[]>().some((t) => t.name === 'Fête 中文 ✓.mkv')).toBe(true)
  })
})

describe('requests', () => {
  it('reads a POST from its body only, and wants a boundary on multipart', async () => {
    await start()
    const hash = hashOf('Sintel')
    const post = (url: string, body: string, type: string) => fetch(h.base + url, { method: 'POST', headers: { Cookie: h.cookie(), 'Content-Type': type }, body })
    // qBittorrent ignores a POST's query string.
    expect((await post(`torrents/properties?hash=${hash}`, '', 'application/x-www-form-urlencoded')).status).toBe(400)
    expect((await post('torrents/properties', `hash=${hash}`, 'application/x-www-form-urlencoded')).status).toBe(200)
    expect((await h.get('torrents/properties', { hash })).status).toBe(200)
    expect((await post('torrents/add', 'urls=x', 'multipart/form-data')).status).toBe(400)
  })
})

describe('torrents/info parameters', () => {
  it('rejects an unknown sort key and starts over at an out-of-range offset', async () => {
    await start()
    expect((await h.get('torrents/info', { sort: 'nonsense' })).status).toBe(400)
    const all = (await h.get('torrents/info')).json<Info[]>()
    expect((await h.get('torrents/info', { offset: all.length + 5 })).json<Info[]>()).toHaveLength(all.length)
    expect((await h.get('torrents/info', { offset: -2 })).json<Info[]>()).toHaveLength(2)
  })
})

describe('actions', () => {
  it('starts a stopped torrent on setForceStart value=false, as qBittorrent does', async () => {
    await start()
    const debian = hashOf('debian-12.8.0-amd64-DVD-1.iso')
    expect((await info(debian)).state).toBe('stoppedDL')
    await h.post('torrents/setForceStart', { hashes: debian, value: false })
    h.advance(1000)
    const t = await info(debian)
    expect(t.force_start).toBe(false)
    expect(t.state).not.toBe('stoppedDL')
  })

  it('requires the inactive seeding limit and clamps share limits', async () => {
    await start()
    const sintel = hashOf('Sintel')
    expect((await h.post('torrents/setShareLimits', { hashes: sintel, ratioLimit: 2, seedingTimeLimit: 60 })).status).toBe(400)
    await h.post('torrents/setShareLimits', { hashes: sintel, ratioLimit: -5, seedingTimeLimit: 9_999_999, inactiveSeedingTimeLimit: -2 })
    expect(await info(sintel)).toMatchObject({ ratio_limit: -1, seeding_time_limit: 525_600, inactive_seeding_time_limit: -2 })
  })

  it('reads only `stopped` on 5.0 (the old `paused` is ignored)', async () => {
    await start()
    await h.post('torrents/add', { urls: '7'.repeat(40), paused: true })
    expect((await info('7'.repeat(40))).state).not.toBe('stoppedDL')
  })

  it('answers save path errors per endpoint', async () => {
    await start()
    const sintel = hashOf('Sintel')
    expect((await h.post('torrents/setLocation', { hashes: sintel, location: ' ' })).status).toBe(400)
    expect((await h.post('torrents/setLocation', { hashes: sintel, location: 'relative/dir' })).status).toBe(409)
    expect((await h.post('torrents/setLocation', { hashes: sintel, location: '/proc/x' })).status).toBe(409)
    // Not writable: 403 from setSavePath — the session is still fine.
    expect((await h.post('torrents/setSavePath', { id: sintel, path: '/usr/share/x' })).status).toBe(403)
    expect((await h.get('app/version')).status).toBe(200)
  })

  it('skips invalid tags and category names instead of failing', async () => {
    await start()
    expect((await h.post('torrents/createTags', { tags: 'ok, ,fine' })).status).toBe(200)
    expect((await h.get('torrents/tags')).json<string[]>()).toEqual(expect.arrayContaining(['ok', 'fine']))
    expect((await h.post('torrents/add', { urls: '8'.repeat(40), category: 'bad//name' })).text).toBe('Ok.')
    expect((await info('8'.repeat(40))).category).toBe('')
    expect((await h.get('torrents/categories')).json<object>()).not.toHaveProperty(['bad//name'])
  })
})

describe('qBittorrent 5.1 (Web API 2.11.4)', () => {
  it('edits web seeds, replaces tags and keeps cookies; 5.0 has none of these', async () => {
    await start('2.11.4')
    expect((await h.get('app/version')).text).toBe('v5.1.2')
    const arch = hashOf('archlinux-2024.12.01-x86_64.iso')
    await h.post('torrents/addWebSeeds', { hash: arch, urls: 'https://mirror.example.org/arch/' })
    expect((await h.post('torrents/addWebSeeds', { hash: arch, urls: 'nope' })).status).toBe(400)
    expect((await h.post('torrents/editWebSeed', { hash: arch, origUrl: 'https://missing/', newUrl: 'https://x.example.org/' })).status).toBe(409)
    await h.post('torrents/editWebSeed', { hash: arch, origUrl: 'https://mirror.example.org/arch/', newUrl: 'https://mirror2.example.org/arch/' })
    await h.post('torrents/removeWebSeeds', { hash: arch, urls: 'https://geo.mirror.pkgbuild.com/iso/2024.12.01/' })
    const seeds = (await h.get('torrents/webseeds', { hash: arch })).json<{ url: string }[]>().map((s) => s.url)
    expect(seeds).toContain('https://mirror2.example.org/arch/')
    expect(seeds).not.toContain('https://geo.mirror.pkgbuild.com/iso/2024.12.01/')

    await h.post('torrents/setTags', { hashes: arch, tags: 'fresh,iso' })
    expect((await info(arch)).tags).toBe('fresh, iso')

    const cookies = [{ name: 'sid', value: 'x', domain: 'example.org', path: '/', expirationDate: 1_900_000_000 }]
    await h.post('app/setCookies', { cookies: JSON.stringify(cookies) })
    expect((await h.get('app/cookies')).json()).toEqual(cookies)
    expect((await h.post('app/setCookies', { cookies: '{' })).status).toBe(400)

    await h.close()
    await start()
    for (const path of ['torrents/setTags', 'torrents/removeWebSeeds', 'app/setCookies']) expect((await h.post(path)).status, path).toBe(404)
  })
})

describe('rss', () => {
  it('refreshes every feed on the rss_refresh_interval timer', async () => {
    await start()
    type Feed = { url: string; isLoading: boolean; articles: { title: string }[] }
    const feeds = async (): Promise<Feed[]> => {
      const out: Feed[] = []
      const walk = (node: Record<string, unknown>) => {
        for (const v of Object.values(node)) {
          const o = v as Record<string, unknown>
          if (typeof o.url === 'string') out.push(o as unknown as Feed)
          else walk(o)
        }
      }
      walk((await h.get('rss/items', { withData: true })).json<Record<string, unknown>>())
      return out
    }
    const vodo = async () => (await feeds()).find((f) => f.url === 'https://vodo.net/feeds/public')!
    expect((await vodo()).articles.some((a) => a.title === 'Pioneer One S02E01')).toBe(false)
    h.advance(29 * 60_000)
    expect((await feeds()).some((f) => f.isLoading)).toBe(false)
    h.advance(60_000)
    expect((await feeds()).every((f) => f.isLoading)).toBe(true)
    h.advance(3000)
    expect((await vodo()).articles[0]!.title).toBe('Pioneer One S02E01')
  })
})

describe('memory over a long run', () => {
  it('does not keep every session of repeated logins', async () => {
    await start()
    // A fresh session each time (a login with a valid session just keeps it).
    for (let i = 0; i < 300; i++) {
      h.dropCookie()
      await h.login()
    }
    expect(h.world.sessions.size).toBeLessThanOrEqual(256)
    expect((await h.get('app/version')).status).toBe(200)
  })

  it('keeps a bounded number of search links', async () => {
    await start()
    for (let i = 0; i < 80; i++) h.world.rememberLink(`https://example.org/${i}`, { name: String(i), size: 1 })
    expect(h.world.knownLinks.size).toBe(80)
    for (let i = 0; i < 6000; i++) h.world.rememberLink(`https://example.org/more/${i}`, { name: String(i), size: 1 })
    expect(h.world.knownLinks.size).toBe(5000)
    expect(h.world.knownLinks.has('https://example.org/more/5999')).toBe(true)
  })
})
