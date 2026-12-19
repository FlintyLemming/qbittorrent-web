// @vitest-environment node
import { afterEach, describe, expect, it } from 'vitest'
import { API_5_0 } from '../../mock/version'
import { startMock, type Harness } from './harness'

type Main = {
  rid: number
  full_update?: boolean
  torrents?: Record<string, Record<string, unknown>>
  torrents_removed?: string[]
  categories?: Record<string, Record<string, unknown>>
  categories_removed?: string[]
  tags?: string[]
  tags_removed?: string[]
  trackers?: Record<string, string[]>
  server_state?: Record<string, unknown>
}

let h: Harness
afterEach(() => h?.close())

const hashOf = (name: string): string => [...h.world.torrents.values()].find((t) => t.name === name)!.hash

async function main(rid: number): Promise<Main> {
  return (await h.get('sync/maindata', { rid })).json<Main>()
}

describe('sync/maindata', () => {
  it('starts with a full update of ~30 torrents in every state', async () => {
    // As 5.0 sends them (5.3: webapi216-sync.test.ts).
    h = await startMock({ api: API_5_0 })
    await h.login()
    const d = await main(0)
    expect(d.full_update).toBe(true)
    const torrents = Object.entries(d.torrents!)
    expect(torrents.length).toBeGreaterThanOrEqual(28)
    for (const [hash, t] of torrents) {
      expect(hash).toMatch(/^[0-9a-f]{40}$/)
      expect(t.hash).toBeUndefined()
    }
    const states = new Set(torrents.map(([, t]) => t.state))
    for (const s of ['downloading', 'stalledDL', 'metaDL', 'queuedDL', 'stoppedDL', 'checkingDL', 'uploading', 'stalledUP', 'stoppedUP', 'queuedUP', 'forcedUP', 'moving', 'error', 'missingFiles'])
      expect(states, s).toContain(s)
    expect(d.categories).toHaveProperty(['Linux/Ubuntu'])
    expect(d.categories!.Datasets).toEqual({ name: 'Datasets', savePath: '/data/datasets', download_path: '/downloads/incomplete' })
    expect(d.tags).toContain('iso')
    expect(Object.keys(d.trackers!).length).toBeGreaterThan(10)
    expect(d.server_state).toMatchObject({ refresh_interval: 1500, connection_status: 'connected', use_subcategories: true, queueing: true })
    expect(d.server_state!.dht_nodes).toBeGreaterThan(0)
    expect(d.server_state!.free_space_on_disk).toBeGreaterThan(0)
  })

  it('answers later polls with only what changed', async () => {
    h = await startMock()
    await h.login()
    const full = await main(0)
    h.advance(1500)
    const d = await main(full.rid)
    expect(d.full_update).toBeUndefined()
    expect(d.rid).not.toBe(full.rid)
    const ubuntu = d.torrents![hashOf('ubuntu-24.04.1-desktop-amd64.iso')]!
    expect(ubuntu.progress).toBeGreaterThan(Number(full.torrents![hashOf('ubuntu-24.04.1-desktop-amd64.iso')]!.progress))
    expect(ubuntu.name).toBeUndefined()
    expect(ubuntu.save_path).toBeUndefined()
    expect(d.categories).toBeUndefined()
    expect(d.tags).toBeUndefined()
    // A poll with the same answer's rid again works (several tabs), an unknown one gets everything.
    expect((await main(full.rid)).full_update).toBeUndefined()
    expect((await main(987654)).full_update).toBe(true)
  })

  it('reflects actions: state, removals, categories, tags, trackers', async () => {
    // As 5.0 sends them (5.3: webapi216-sync.test.ts).
    h = await startMock({ api: API_5_0 })
    await h.login()
    let rid = (await main(0)).rid
    const fedora = hashOf('Fedora-Workstation-Live-x86_64-41')
    const arch = hashOf('archlinux-2024.12.01-x86_64.iso')

    await h.post('torrents/stop', { hashes: fedora })
    let d = await main(rid)
    rid = d.rid
    expect(d.torrents![fedora]!.state).toBe('stoppedDL')
    expect(d.torrents![fedora]!.dlspeed).toBe(0)

    await h.post('torrents/createCategory', { category: 'Backups', savePath: '/data/backups' })
    await h.post('torrents/createTags', { tags: 'keep,later' })
    await h.post('torrents/addTrackers', { hash: arch, urls: 'udp://tracker.opentrackr.org:1337/announce' })
    d = await main(rid)
    rid = d.rid
    expect(d.categories).toEqual({ Backups: { name: 'Backups', savePath: '/data/backups' } })
    expect(d.tags?.sort()).toEqual(['keep', 'later'])
    expect(d.trackers!['udp://tracker.opentrackr.org:1337/announce']).toContain(arch)
    expect(d.torrents![arch]!.trackers_count).toBe(1)

    await h.post('torrents/delete', { hashes: fedora, deleteFiles: false })
    await h.post('torrents/removeCategories', { categories: 'Backups' })
    await h.post('torrents/deleteTags', { tags: 'later' })
    d = await main(rid)
    expect(d.torrents_removed).toEqual([fedora])
    expect(d.categories_removed).toEqual(['Backups'])
    expect(d.tags_removed).toEqual(['later'])
  })
})

describe('sync/torrentPeers', () => {
  it('lists connected peers keyed by ip:port and diffs later polls', async () => {
    // As 5.0 sends them (5.3: webapi216-sync.test.ts).
    h = await startMock({ api: API_5_0 })
    await h.login()
    const ubuntu = hashOf('ubuntu-24.04.1-desktop-amd64.iso')
    const r = (await h.get('sync/torrentPeers', { hash: ubuntu, rid: 0 })).json<{ rid: number; full_update: boolean; show_flags: boolean; peers: Record<string, Record<string, unknown>> }>()
    expect(r.full_update).toBe(true)
    expect(r.show_flags).toBe(true)
    const entries = Object.entries(r.peers)
    expect(entries.length).toBeGreaterThan(5)
    for (const [key, p] of entries) {
      expect(key).toBe(String(p.ip).includes(':') ? `[${p.ip}]:${p.port}` : `${p.ip}:${p.port}`)
      expect(p).toHaveProperty('client')
      expect(p).toHaveProperty('country_code')
      expect(String(p.flags_desc)).toContain(' = ')
    }
    expect(entries.some(([, p]) => Number(p.dl_speed) > 0)).toBe(true)
    h.advance(2000)
    const d = (await h.get('sync/torrentPeers', { hash: ubuntu, rid: r.rid })).json<{ full_update?: boolean; peers?: Record<string, Record<string, unknown>> }>()
    expect(d.full_update).toBeUndefined()
    for (const p of Object.values(d.peers ?? {})) expect(p.client === undefined || typeof p.client === 'string').toBe(true)
    expect((await h.get('sync/torrentPeers', { hash: '0'.repeat(40), rid: 0 })).status).toBe(404)
  })

  it('has no peers for a stopped torrent', async () => {
    h = await startMock()
    await h.login()
    const r = (await h.get('sync/torrentPeers', { hash: hashOf('Plan 9 from Outer Space (1959)'), rid: 0 })).json<{ peers: object }>()
    expect(r.peers).toEqual({})
  })
})
