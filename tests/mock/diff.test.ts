// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { RidCounter, RidStore, diffEntities, mainResponse, peersResponse, type MainSnapshot } from '../../mock/diff'

const snap = (over: Partial<MainSnapshot> = {}): MainSnapshot => ({
  torrents: { aa: { name: 'A', progress: 0.5, state: 'downloading' } },
  categories: { Linux: { name: 'Linux', savePath: '/dl/linux' } },
  tags: ['iso'],
  trackers: { 'udp://t/announce': ['aa'] },
  server_state: { dl_info_speed: 1, dht_nodes: 300 },
  ...over,
})

describe('maindata diffs', () => {
  it('answers a full update without a previous snapshot', () => {
    const r = mainResponse(undefined, snap(), 7)
    expect(r).toMatchObject({ rid: 7, full_update: true, tags: ['iso'], trackers: { 'udp://t/announce': ['aa'] } })
  })

  it('leaves empty sections out of a full update, as qBittorrent does', () => {
    const r = mainResponse(undefined, snap({ torrents: {}, categories: {}, tags: [], trackers: {} }), 3)
    expect(r).toEqual({ rid: 3, full_update: true, server_state: { dl_info_speed: 1, dht_nodes: 300 } })
  })

  it('treats names like __proto__ and constructor as plain keys', () => {
    // As keyed() builds them: own keys on an object without a prototype.
    const odd = (): Record<string, Record<string, string>> =>
      Object.assign(
        Object.create(null) as Record<string, Record<string, string>>,
        Object.fromEntries(['__proto__', 'constructor'].map((name) => [name, { name, savePath: '' }])),
      )
    const added = mainResponse(snap({ categories: {} }), snap({ categories: odd() }), 4)
    expect(Object.keys(added.categories as object).sort()).toEqual(['__proto__', 'constructor'])
    const removed = mainResponse(snap({ categories: odd() }), snap({ categories: {} }), 5)
    expect([...(removed.categories_removed as string[])].sort()).toEqual(['__proto__', 'constructor'])
    // An untouched "constructor" is not mistaken for a change against Object.prototype.constructor.
    expect(mainResponse(snap({ categories: odd() }), snap({ categories: odd() }), 6)).toEqual({ rid: 6 })
  })

  it('sends only changed torrent and category fields, and tag/tracker changes', () => {
    const prev = snap()
    const cur = snap({
      torrents: { aa: { name: 'A', progress: 0.6, state: 'downloading' }, bb: { name: 'B', progress: 1, state: 'uploading' } },
      categories: { Linux: { name: 'Linux', savePath: '/new' }, BSD: { name: 'BSD', savePath: '' } },
      tags: ['new'],
      trackers: { 'udp://t/announce': ['aa', 'bb'] },
      server_state: { dl_info_speed: 5, dht_nodes: 300 },
    })
    const r = mainResponse(prev, cur, 8)
    expect(r.full_update).toBeUndefined()
    expect(r.torrents).toEqual({ aa: { progress: 0.6 }, bb: { name: 'B', progress: 1, state: 'uploading' } })
    // An edited category carries only what changed; a new one comes whole.
    expect(r.categories).toEqual({ Linux: { savePath: '/new' }, BSD: { name: 'BSD', savePath: '' } })
    expect(r.tags).toEqual(['new'])
    expect(r.tags_removed).toEqual(['iso'])
    expect(r.trackers).toEqual({ 'udp://t/announce': ['aa', 'bb'] })
    expect(r.server_state).toEqual({ dl_info_speed: 5 })
  })

  it('reports removals and leaves out empty sections', () => {
    const r = mainResponse(snap(), snap({ torrents: {}, categories: {}, trackers: {} }), 9)
    expect(r).toEqual({ rid: 9, torrents_removed: ['aa'], categories_removed: ['Linux'], trackers_removed: ['udp://t/announce'] })
    expect(mainResponse(snap(), snap(), 10)).toEqual({ rid: 10 })
  })

  it('has no tracker sections where the API has no tracker map', () => {
    const r = mainResponse(undefined, snap({ trackers: null }), 1)
    expect('trackers' in r).toBe(false)
  })
})

describe('peer diffs and the rid store', () => {
  it('diffs peers by field', () => {
    const prev = { peers: { '1.2.3.4:5': { dl_speed: 1, client: 'x' } }, show_flags: true }
    const cur = { peers: { '1.2.3.4:5': { dl_speed: 2, client: 'x' }, '[2001:db8::1]:6': { dl_speed: 0, client: 'y' } }, show_flags: true }
    expect(peersResponse(undefined, cur, 3)).toMatchObject({ full_update: true, show_flags: true })
    expect(peersResponse(prev, cur, 4)).toEqual({ rid: 4, peers: { '1.2.3.4:5': { dl_speed: 2 }, '[2001:db8::1]:6': { dl_speed: 0, client: 'y' } } })
    expect(diffEntities(cur.peers, prev.peers, 'fields').removed).toEqual(['[2001:db8::1]:6'])
  })

  it('keeps the last snapshots only, with ids unique across stores', () => {
    const counter = new RidCounter()
    const a = new RidStore<number>(counter, 2)
    const b = new RidStore<number>(counter, 2)
    const r1 = a.put(1)
    const r2 = b.put(2)
    const r3 = a.put(3)
    const r4 = a.put(4)
    expect(new Set([r1, r2, r3, r4]).size).toBe(4)
    expect(a.get(r1)).toBeUndefined()
    expect(a.get(r2)).toBeUndefined()
    expect(a.get(r3)).toBe(3)
    expect(b.get(r2)).toBe(2)
  })
})
