// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { startMock, type Harness } from './harness'

type Info = Record<string, number | string | boolean> & { hash: string; name: string; state: string }

let h: Harness
beforeEach(async () => {
  h = await startMock()
  await h.login()
})
afterEach(() => h.close())

const hashOf = (name: string): string => [...h.world.torrents.values()].find((t) => t.name === name)!.hash
const info = async (name: string): Promise<Info> => (await h.get('torrents/info', { hashes: hashOf(name) })).json<Info[]>()[0]!

describe('simulation', () => {
  it('finishes downloads, which then seed and log it', async () => {
    const bbb = await info('bbb_sunflower_2160p_60fps_normal.mp4')
    expect(bbb.state).toBe('downloading')
    expect(bbb.completion_on).toBe(-1)
    for (let i = 0; i < 20; i++) h.advance(15_000)
    const done = await info('bbb_sunflower_2160p_60fps_normal.mp4')
    expect(done.progress).toBe(1)
    expect(done.amount_left).toBe(0)
    expect(['uploading', 'stalledUP', 'queuedUP']).toContain(done.state)
    expect(Number(done.completion_on)).toBeGreaterThan(Number(bbb.added_on))
    expect(done.priority).toBe(0)
    const log = (await h.get('log/main')).json<{ message: string }[]>()
    expect(log.some((e) => e.message === 'Torrent download finished. Torrent: "bbb_sunflower_2160p_60fps_normal.mp4"')).toBe(true)
  })

  it('evolves speeds, progress and seen-complete with time, within the limits', async () => {
    const a = await info('ubuntu-24.04.1-desktop-amd64.iso')
    h.advance(1500)
    const b = await info('ubuntu-24.04.1-desktop-amd64.iso')
    expect(Number(b.progress)).toBeGreaterThan(Number(a.progress))
    expect(Number(b.downloaded)).toBeGreaterThan(Number(a.downloaded))
    expect(Number(b.dlspeed)).toBeGreaterThan(0)
    expect(Number(b.eta)).toBeLessThan(8_640_000)
    expect(Number(b.seen_complete)).toBeGreaterThanOrEqual(Math.floor(Date.parse('2026-12-19T10:00:00Z') / 1000))
    // The per-torrent limit of the Wikipedia dump (4 MiB/s).
    expect(Number((await info('enwiki-20241201')).dlspeed)).toBeLessThanOrEqual(4 * 1024 * 1024)
    // The dead swarm never gets past what its peers have.
    h.advance(3_600_000)
    const libri = await info('LibriSpeech')
    expect(libri.state).toBe('stalledDL')
    expect(Number(libri.progress)).toBeLessThan(0.874)
  })

  it('finishes checks and moves, and promotes queued downloads as slots free up', async () => {
    h.advance(6 * 60_000)
    expect((await info('fma_large')).state).toBe('queuedDL')
    const charge = await info('Charge - Blender Open Movie (2022)')
    expect(charge.save_path).toBe('/mnt/nas/archive/Blender')
    expect(charge.state).not.toBe('moving')
    const queuedBefore = (await h.get('torrents/info')).json<Info[]>().filter((t) => t.state === 'queuedDL').length
    // Remove three active downloads: three queued ones take their places.
    const ids = ['ubuntu-24.04.1-desktop-amd64.iso', 'Fedora-Workstation-Live-x86_64-41', 'enwiki-20241201'].map(hashOf).join('|')
    await h.post('torrents/delete', { hashes: ids, deleteFiles: true })
    h.advance(1000)
    const queuedAfter = (await h.get('torrents/info')).json<Info[]>().filter((t) => t.state === 'queuedDL').length
    expect(queuedAfter).toBe(queuedBefore - 3)
  })

  it('applies the global share ratio limit', async () => {
    await h.post('app/setPreferences', { json: JSON.stringify({ max_ratio_enabled: true, max_ratio: 2 }) })
    h.advance(2000)
    const sintel = await info('Sintel')
    expect(sintel.state).toBe('stoppedUP')
    expect(sintel.max_ratio).toBe(2)
    const log = (await h.get('log/main')).json<{ message: string }[]>()
    expect(log.some((e) => /reached the share (ratio )?limit.*Sintel/.test(e.message))).toBe(true)
  })

  it('catches up a long gap quickly and keeps every number finite', async () => {
    const started = performance.now()
    h.advance(36 * 3_600_000)
    // The session timed out meanwhile.
    expect((await h.get('app/version')).status).toBe(403)
    await h.login()
    const d = (await h.get('sync/maindata', { rid: 0 })).json<{ torrents: Record<string, Record<string, unknown>>; server_state: Record<string, unknown> }>()
    expect(performance.now() - started).toBeLessThan(5000)
    for (const t of Object.values(d.torrents)) for (const [k, v] of Object.entries(t)) if (typeof v === 'number') expect(Number.isFinite(v), k).toBe(true)
    expect(Number(d.server_state.alltime_dl)).toBeGreaterThan(21_574_182_330_112)
    expect(Object.values(d.torrents).some((t) => t.state === 'metaDL')).toBe(true)
  })
})
