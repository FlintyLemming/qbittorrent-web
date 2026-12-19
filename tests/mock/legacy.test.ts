// @vitest-environment node
import { afterEach, describe, expect, it } from 'vitest'
import { startMock, type Harness } from './harness'

type Info = Record<string, unknown> & { hash: string; name: string; state: string }

let h: Harness
afterEach(() => h?.close())

const hashOf = (name: string): string => [...h.world.torrents.values()].find((t) => t.name === name)!.hash

describe('qBittorrent 4.6 mode (Web API 2.9.3)', () => {
  it('reports the old versions and pause/resume instead of stop/start', async () => {
    h = await startMock({ api: '2.9.3' })
    await h.login()
    expect((await h.get('app/version')).text).toBe('v4.6.7')
    expect((await h.get('app/webapiVersion')).text).toBe('2.9.3')
    const tails = hashOf('tails-amd64-6.10.img')
    expect((await h.post('torrents/stop', { hashes: tails })).status).toBe(404)
    expect((await h.post('torrents/start', { hashes: tails })).status).toBe(404)
    expect((await h.post('torrents/pause', { hashes: tails })).status).toBe(200)
    const paused = (await h.get('torrents/info', { filter: 'paused' })).json<Info[]>()
    expect(paused.map((t) => t.hash)).toContain(tails)
    expect(paused.every((t) => t.state === 'pausedDL' || t.state === 'pausedUP')).toBe(true)
    await h.post('torrents/resume', { hashes: tails })
    h.advance(1000)
    expect((await h.get('torrents/info', { hashes: tails })).json<Info[]>()[0]!.state).not.toMatch(/^paused/)
    const log = (await h.get('log/main')).json<{ message: string }[]>()
    expect(log.some((e) => e.message.startsWith('Torrent paused.'))).toBe(true)
  })

  it('has the tracker map, but not the 5.0 torrent fields', async () => {
    h = await startMock({ api: '2.9.3' })
    await h.login()
    const d = (await h.get('sync/maindata', { rid: 0 })).json<{ trackers?: Record<string, string[]>; torrents: Record<string, Record<string, unknown>>; server_state: Record<string, unknown> }>()
    // 4.5 and 4.6 already sent `trackers`.
    expect(Object.keys(d.trackers ?? {}).length).toBeGreaterThan(10)
    const states = new Set(Object.values(d.torrents).map((t) => t.state))
    expect(states).toContain('pausedDL')
    expect(states).toContain('pausedUP')
    expect(states).not.toContain('stoppedDL')
    const one = Object.values(d.torrents)[0]!
    for (const k of ['popularity', 'has_metadata', 'private', 'comment', 'reannounce', 'root_path']) expect(one, k).not.toHaveProperty(k)
    for (const k of ['content_path', 'download_path', 'infohash_v1', 'inactive_seeding_time_limit', 'max_inactive_seeding_time']) expect(one, k).toHaveProperty(k)
    expect(d.server_state.last_external_address_v4).toBeUndefined()
    const sintel = hashOf('Sintel')
    const p = (await h.get('torrents/properties', { hash: sintel })).json<Record<string, unknown>>()
    expect(p).toMatchObject({ is_private: false, hash: sintel, name: 'Sintel' })
    for (const k of ['isPrivate', 'private', 'has_metadata', 'popularity']) expect(p, k).not.toHaveProperty(k)
  })

  it('has start_paused_enabled, honours `paused` on add, and has only the endpoints 4.6 had', async () => {
    h = await startMock({ api: '2.9.3' })
    await h.login()
    const prefs = (await h.get('app/preferences')).json<Record<string, unknown>>()
    expect(prefs.start_paused_enabled).toBe(false)
    expect(prefs.add_stopped_enabled).toBeUndefined()
    expect(prefs.python).toBeUndefined()
    await h.post('torrents/add', { urls: '4'.repeat(40), paused: true })
    expect((await h.get('torrents/info', { hashes: '4'.repeat(40) })).json<Info[]>()[0]!.state).toBe('pausedDL')
    expect((await h.post('app/getDirectoryContent', { dirPath: '/' })).status).toBe(404)
    expect((await h.post('app/sendTestEmail')).status).toBe(404)
    expect((await h.post('torrents/addWebSeeds', { hash: hashOf('Sintel'), urls: 'https://x.example.org/' })).status).toBe(404)
    expect((await h.post('transfer/setSpeedLimitsMode', { mode: 1 })).status).toBe(200)
    expect((await h.get('transfer/speedLimitsMode')).text).toBe('1')
    expect(Number((await h.get('torrents/count')).text)).toBe(h.world.torrents.size)
    const { id } = (await h.post('search/start', { pattern: 'debian', plugins: 'all', category: 'all' })).json<{ id: number }>()
    h.advance(10_000)
    const r = (await h.get('search/results', { id })).json<{ results: Record<string, unknown>[] }>()
    expect(r.results[0]!.engineName).toBeUndefined()
    expect(r.results[0]!.pubDate).toBeUndefined()
  })

  it('maps 2.8.19 to qBittorrent 4.5, without the tracker map (to see the client fallback)', async () => {
    h = await startMock({ api: '2.8.19' })
    await h.login()
    expect((await h.get('app/version')).text).toBe('v4.5.5')
    expect((await h.get('sync/maindata', { rid: 0 })).json<{ trackers?: unknown }>().trackers).toBeUndefined()
  })
})
