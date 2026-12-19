import { describe, expect, it } from 'vitest'
import type { Torrent } from '~/api/types'
import { nameRanks, sameOrder, SORT_KEYS, sortTorrents, when } from '~/pages/torrents/sorting'
import { COLUMN_IDS } from '~/pages/torrents/columnLayout'
import { torrent } from './fixtures'

const list: Torrent[] = [
  torrent('h1', { name: 'file 10', size: 300, dlspeed: 0, state: 'stoppedDL', priority: 0, category: 'b' }),
  torrent('h2', { name: 'File 9', size: 100, dlspeed: 50, state: 'downloading', priority: 2, category: 'a' }),
  torrent('h3', { name: 'alpha', size: 300, dlspeed: 0, state: 'uploading', priority: 1, category: '' }),
  torrent('h4', { name: 'Beta', size: 200, dlspeed: 50, state: 'error', priority: -1, category: 'a' }),
]
const ranks = nameRanks(list)
const rank = (t: Torrent) => ranks.get(t.hash)!
const sorted = (col: string, desc = false) => sortTorrents(list, col, desc, rank).map((t) => t.hash)

describe('sorting', () => {
  it('ranks names naturally and case-insensitively', () => {
    expect([...ranks.entries()].sort((a, b) => a[1] - b[1]).map(([h]) => h)).toEqual(['h3', 'h4', 'h2', 'h1'])
    expect(sorted('name')).toEqual(['h3', 'h4', 'h2', 'h1'])
    expect(sorted('name', true)).toEqual(['h1', 'h2', 'h4', 'h3'])
  })

  it('breaks ties by name, ascending, in both directions', () => {
    expect(sorted('size')).toEqual(['h2', 'h4', 'h3', 'h1'])
    expect(sorted('size', true)).toEqual(['h3', 'h1', 'h4', 'h2'])
    expect(sorted('dlspeed', true)).toEqual(['h4', 'h2', 'h3', 'h1'])
  })

  it('puts torrents that are not queued after the queue', () => {
    expect(sorted('priority')).toEqual(['h3', 'h2', 'h4', 'h1'])
  })

  it('orders states by what they are doing, and text columns as text', () => {
    expect(sorted('state')).toEqual(['h2', 'h3', 'h1', 'h4'])
    expect(sorted('category')).toEqual(['h3', 'h4', 'h2', 'h1'])
  })

  it('sorts the sentinels where they read: ∞ limits last, global ratio limit first, never-dates oldest', () => {
    const l = [
      torrent('g', { name: 'g', ratio_limit: -2, dl_limit: 0, completion_on: 0xffffffff, eta: 8640000 }),
      torrent('n', { name: 'n', ratio_limit: -1, dl_limit: -1, completion_on: -1, eta: 60 }),
      torrent('x', { name: 'x', ratio_limit: 2, dl_limit: 2048, completion_on: 1_700_000_000, eta: 3600 }),
      torrent('y', { name: 'y', ratio_limit: 0.5, dl_limit: 1024, completion_on: 1_600_000_000, eta: 0 }),
    ]
    const r = nameRanks(l)
    const by = (col: string, desc = false) => sortTorrents(l, col, desc, (t) => r.get(t.hash)!).map((t) => t.hash)
    expect(by('ratio_limit')).toEqual(['g', 'y', 'x', 'n'])
    expect(by('dl_limit')).toEqual(['y', 'x', 'g', 'n'])
    // Never completed (0xffffffff from older servers, -1) after every real date when the newest come first.
    expect(by('completion_on', true)).toEqual(['x', 'y', 'g', 'n'])
    expect(by('eta')).toEqual(['y', 'n', 'x', 'g'])
    expect(when(0xffffffff)).toBe(-1)
    expect(when(0)).toBe(-1)
    expect(when(undefined)).toBe(-1)
    expect(when(1_700_000_000)).toBe(1_700_000_000)
  })

  it('sorts share limit settings in the order qBittorrent lists them, Default first and missing ones before', () => {
    const l = [
      torrent('s1', { name: 'a', share_limit_action: 'EnableSuperSeeding', share_limits_mode: 'MatchAll' }),
      torrent('s2', { name: 'b', share_limit_action: 'Stop', share_limits_mode: 'Default' }),
      torrent('s3', { name: 'c', share_limit_action: 'Default', share_limits_mode: 'MatchAny' }),
      torrent('s4', { name: 'd' }),
    ]
    const r = nameRanks(l)
    const by = (col: string) => sortTorrents(l, col, false, (t) => r.get(t.hash)!).map((t) => t.hash)
    expect(by('share_limit_action')).toEqual(['s4', 's3', 's2', 's1'])
    expect(by('share_limits_mode')).toEqual(['s4', 's2', 's3', 's1'])
  })

  it('has a sort key for every column but the name', () => {
    expect(COLUMN_IDS.filter((id) => id !== 'name' && !SORT_KEYS[id])).toEqual([])
  })

  it('does not change the input and keeps the order of an unknown column by name', () => {
    const copy = [...list]
    sortTorrents(list, 'size', true, rank)
    expect(list).toEqual(copy)
    expect(sorted('nonsense')).toEqual(sorted('name'))
  })

  it('compares orders by identity', () => {
    const a = ['x', 'y']
    expect(sameOrder(a, a)).toBe(true)
    expect(sameOrder(a, ['x', 'y'])).toBe(true)
    expect(sameOrder(a, ['y', 'x'])).toBe(false)
    expect(sameOrder(a, ['x'])).toBe(false)
  })

  it('sorts 5,000 torrents quickly', () => {
    const many = Array.from({ length: 5000 }, (_, i) => torrent(`h${i}`, { name: `Torrent ${(i * 7919) % 5000}`, dlspeed: (i * 31) % 97 }))
    const r = nameRanks(many)
    const t0 = performance.now()
    for (let k = 0; k < 5; k++) sortTorrents(many, 'dlspeed', true, (t) => r.get(t.hash)!)
    expect((performance.now() - t0) / 5).toBeLessThan(60)
  })
})
