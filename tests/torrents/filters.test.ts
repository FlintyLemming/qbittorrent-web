import { describe, expect, it } from 'vitest'
import {
  categoryRows,
  categoryWithChildren,
  DEFAULT_FILTERS,
  filterTorrents,
  hashesFor,
  hasTrackerStatuses,
  isFiltered,
  isTrackerStatus,
  sideCounts,
  TRACKER_STATUSES,
  textMatcher,
  trackerIndexFromMap,
  trackerIndexFromTorrents,
  unusedOf,
  validFilters,
  type FilterContext,
  type Filters,
} from '~/pages/torrents/filters'
import { torrent } from './fixtures'

const list = [
  torrent('a', { name: 'Ubuntu 24.04 Desktop ISO', state: 'downloading', dlspeed: 100, category: 'Linux', tags: 'iso, lts', tracker: 'udp://tracker.ubuntu.com:6969/announce' }),
  torrent('b', { name: 'Debian netinst', state: 'stoppedDL', category: 'Linux/Debian', tags: 'iso', tracker: 'http://bttracker.debian.org:6969/announce' }),
  torrent('c', { name: 'Big Buck Bunny', state: 'uploading', upspeed: 5, category: 'Films', tags: '' }),
  torrent('d', { name: 'Sintel', state: 'stalledUP', category: '', tags: 'cc' }),
  torrent('e', { name: 'Broken', state: 'missingFiles' }),
]

const ctx = (subcategories = false): FilterContext => ({ subcategories, trackers: trackerIndexFromTorrents(list) })
const hashes = (f: Partial<Filters>, c = ctx()) => filterTorrents(list, { ...DEFAULT_FILTERS, ...f }, c).map((t) => t.hash)

describe('filters', () => {
  it('passes everything with the defaults, and says whether anything is filtered', () => {
    expect(hashes({})).toEqual(['a', 'b', 'c', 'd', 'e'])
    expect(isFiltered(DEFAULT_FILTERS)).toBe(false)
    expect(isFiltered({ ...DEFAULT_FILTERS, text: '  ' })).toBe(false)
    expect(isFiltered({ ...DEFAULT_FILTERS, tag: '' })).toBe(true)
  })

  it('filters by status with qBittorrent semantics', () => {
    expect(hashes({ status: 'downloading' })).toEqual(['a', 'b'])
    expect(hashes({ status: 'seeding' })).toEqual(['c', 'd'])
    expect(hashes({ status: 'stopped' })).toEqual(['b'])
    expect(hashes({ status: 'active' })).toEqual(['a', 'c'])
    expect(hashes({ status: 'errored' })).toEqual(['e'])
  })

  it('filters by category, uncategorized, and subcategories when they are on', () => {
    expect(hashes({ category: 'Linux' })).toEqual(['a'])
    expect(hashes({ category: 'Linux' }, ctx(true))).toEqual(['a', 'b'])
    expect(hashes({ category: '' })).toEqual(['d', 'e'])
  })

  it('filters by tag and untagged', () => {
    expect(hashes({ tag: 'iso' })).toEqual(['a', 'b'])
    expect(hashes({ tag: 'lts' })).toEqual(['a'])
    expect(hashes({ tag: '' })).toEqual(['c', 'e'])
  })

  it('filters by tracker host and trackerless, from torrents or from the tracker map', () => {
    expect(hashes({ tracker: 'tracker.ubuntu.com' })).toEqual(['a'])
    expect(hashes({ tracker: '' })).toEqual(['c', 'd', 'e'])
    expect(hashes({ tracker: 'gone.example' })).toEqual([])
    const fromMap: FilterContext = {
      subcategories: false,
      trackers: trackerIndexFromMap(
        { 'udp://open.example:1337/announce': ['c', 'd', 'zz'], 'https://open.example/announce': ['a'] },
        (h) => list.some((t) => t.hash === h),
      ),
    }
    expect(hashes({ tracker: 'open.example' }, fromMap)).toEqual(['a', 'c', 'd'])
    expect(hashes({ tracker: '' }, fromMap)).toEqual(['b', 'e'])
  })

  it('counts a torrent whose trackers all fail as tracked, as qBittorrent does by trackers_count', () => {
    const l = [
      torrent('f', { tracker: '', trackers_count: 2 }),
      torrent('w', { tracker: 'udp://tracker.example.org:1337/announce', trackers_count: 1 }),
      torrent('none', { tracker: '', trackers_count: 0 }),
      torrent('old', { tracker: '' }),
    ]
    const fromTorrents: FilterContext = { subcategories: false, trackers: trackerIndexFromTorrents(l) }
    const ids = (f: Partial<Filters>, c: FilterContext) => filterTorrents(l, { ...DEFAULT_FILTERS, ...f }, c).map((t) => t.hash)
    expect(ids({ tracker: '' }, fromTorrents)).toEqual(['none', 'old'])
    expect(ids({ tracker: 'tracker.example.org' }, fromTorrents)).toEqual(['w'])
    expect(sideCounts(l, fromTorrents).trackerless).toBe(2)
    const fromMap: FilterContext = {
      subcategories: false,
      trackers: trackerIndexFromMap({ 'udp://tracker.example.org:1337/announce': ['w'] }, () => true, l),
    }
    expect(ids({ tracker: '' }, fromMap)).toEqual(['none', 'old'])
  })

  it('filters by tracker trouble with the maindata flags (Web API 2.11.7+), as the official WebUI does', () => {
    const l = [
      torrent('err', { tracker: 'udp://a.example:1/announce', trackers_count: 1, has_tracker_error: true, has_other_announce_error: false, has_tracker_warning: false }),
      torrent('both', { tracker: '', trackers_count: 2, has_tracker_error: true, has_other_announce_error: true, has_tracker_warning: true }),
      torrent('warn', { tracker: 'udp://a.example:1/announce', trackers_count: 1, has_tracker_error: false, has_other_announce_error: false, has_tracker_warning: true }),
      torrent('ok', { tracker: 'udp://a.example:1/announce', trackers_count: 1, has_tracker_error: false, has_other_announce_error: false, has_tracker_warning: false }),
      // Not announced yet: qBittorrent may send null for the flags.
      torrent('new', { trackers_count: 1, has_tracker_error: null as unknown as boolean }),
      // An older server: no flags at all.
      torrent('old', { tracker: 'udp://a.example:1/announce' }),
    ]
    const c: FilterContext = { subcategories: false, trackers: trackerIndexFromTorrents(l) }
    const ids = (tracker: string) => filterTorrents(l, { ...DEFAULT_FILTERS, tracker }, c).map((t) => t.hash)
    expect(ids('#error')).toEqual(['err', 'both'])
    expect(ids('#other')).toEqual(['both'])
    expect(ids('#warning')).toEqual(['both', 'warn'])
    // A trouble entry is no host: the host filter and 无跟踪器 work as before beside them.
    expect(ids('a.example')).toEqual(['err', 'warn', 'ok', 'old'])
    expect(ids('')).toEqual([])
    expect(sideCounts(l, c).trackerStatus).toEqual({ '#error': 2, '#other': 1, '#warning': 2 })
    expect(hashesFor(l, { tracker: '#warning' }, c)).toEqual(['both', 'warn'])
    expect(sideCounts(list, ctx()).trackerStatus).toEqual({ '#error': 0, '#other': 0, '#warning': 0 })
  })

  it('tells tracker trouble entries from hosts, and when the server has them', () => {
    expect(TRACKER_STATUSES.every(isTrackerStatus)).toBe(true)
    expect(isTrackerStatus('tracker.example.org')).toBe(false)
    expect(isTrackerStatus('')).toBe(false)
    expect(isTrackerStatus(null)).toBe(false)
    expect(validFilters({ ...DEFAULT_FILTERS, tracker: '#error' })).toBe(true)
    // By version (2.11.7+), or by the flags on a torrent whatever the version says.
    expect(hasTrackerStatuses(true, undefined)).toBe(true)
    expect(hasTrackerStatuses(false, undefined)).toBe(false)
    expect(hasTrackerStatuses(false, torrent('old'))).toBe(false)
    expect(hasTrackerStatuses(false, torrent('new', { has_tracker_error: false }))).toBe(true)
    expect(hasTrackerStatuses(false, { has_tracker_error: null as unknown as boolean })).toBe(true)
  })

  it('matches every word of the text, in any case and order', () => {
    expect(hashes({ text: 'iso ubuntu' })).toEqual(['a'])
    expect(hashes({ text: 'BUNNY' })).toEqual(['c'])
    expect(hashes({ text: 'nothing here' })).toEqual([])
    expect(textMatcher('  ')).toBeNull()
  })

  it('combines all filters', () => {
    expect(hashes({ status: 'downloading', tag: 'iso', text: 'deb' }, ctx(true))).toEqual(['b'])
    expect(hashes({ status: 'downloading', category: 'Films' })).toEqual([])
  })

  it('validates stored filters', () => {
    expect(validFilters(DEFAULT_FILTERS)).toBe(true)
    expect(validFilters({ ...DEFAULT_FILTERS, status: 'paused' })).toBe(false)
    expect(validFilters({ ...DEFAULT_FILTERS, tag: 3 })).toBe(false)
    expect(validFilters(null)).toBe(false)
  })
})

describe('sideCounts', () => {
  it('counts each entry over all torrents', () => {
    const c = sideCounts(list, ctx())
    expect(c.total).toBe(5)
    expect(c.status.all).toBe(5)
    expect(c.status.downloading).toBe(2)
    expect(c.status.completed).toBe(2)
    expect(c.uncategorized).toBe(2)
    expect(c.categories.get('Linux')).toBe(1)
    expect(c.categories.get('Linux/Debian')).toBe(1)
    expect(c.untagged).toBe(2)
    expect(c.tags.get('iso')).toBe(2)
    expect(c.trackerless).toBe(3)
    expect(c.trackers.get('bttracker.debian.org')).toBe(1)
  })

  it('adds subcategories to their parents when they are on', () => {
    const c = sideCounts(list, ctx(true))
    expect(c.categories.get('Linux')).toBe(2)
    expect(c.categories.get('Linux/Debian')).toBe(1)
  })

  it('finds unused categories and tags, and the hashes of an entry', () => {
    const c = sideCounts(list, ctx(true))
    expect(unusedOf(['Linux', 'Films', 'Music'], c.categories)).toEqual(['Music'])
    expect(unusedOf(['iso', 'old'], c.tags)).toEqual(['old'])
    expect(hashesFor(list, { tag: 'iso' }, ctx())).toEqual(['a', 'b'])
    expect(hashesFor(list, { status: 'seeding' }, ctx())).toEqual(['c', 'd'])
  })
})

describe('5,000 torrents', () => {
  it('filters and counts within a refresh budget', () => {
    const states = ['downloading', 'stalledDL', 'uploading', 'stalledUP', 'stoppedDL', 'stoppedUP', 'queuedDL', 'error'] as const
    const many = Array.from({ length: 5000 }, (_, i) =>
      torrent(`h${i}`, {
        name: `Torrent ${i} linux iso`,
        state: states[i % states.length],
        category: i % 3 ? `Cat${i % 7}/Sub${i % 2}` : '',
        tags: i % 4 ? `t${i % 5}, t${i % 9}` : '',
        tracker: i % 6 ? `udp://tracker${i % 11}.example.org:1337/announce` : '',
        upspeed: i % 2,
      }),
    )
    const c: FilterContext = { subcategories: true, trackers: trackerIndexFromTorrents(many) }
    const f: Filters = { status: 'active', category: 'Cat3', tag: 't2', tracker: 'tracker4.example.org', text: 'linux 1' }
    const t0 = performance.now()
    for (let k = 0; k < 5; k++) {
      filterTorrents(many, f, c)
      sideCounts(many, c)
    }
    expect((performance.now() - t0) / 5).toBeLessThan(60)
  })
})

describe('categoryRows', () => {
  it('lists categories flat and sorted naturally without subcategories', () => {
    expect(categoryRows(['b', 'A10', 'A9'], false).map((r) => r.label)).toEqual(['A9', 'A10', 'b'])
  })

  it('builds a tree with parents that are no category of their own', () => {
    const rows = categoryRows(['Linux/Debian', 'Films', 'Linux/Arch/x86'], true)
    expect(rows.map((r) => [r.name, r.label, r.depth, r.real, r.hasChildren])).toEqual([
      ['Films', 'Films', 0, true, false],
      ['Linux', 'Linux', 0, false, true],
      ['Linux/Arch', 'Arch', 1, false, true],
      ['Linux/Arch/x86', 'x86', 2, true, false],
      ['Linux/Debian', 'Debian', 1, true, false],
    ])
  })

  it('hides what is under a folded parent', () => {
    const rows = categoryRows(['Linux/Debian', 'Linux/Arch/x86', 'Films'], true, new Set(['Linux/Arch']))
    expect(rows.map((r) => r.name)).toEqual(['Films', 'Linux', 'Linux/Arch', 'Linux/Debian'])
  })

  it('removes a parent together with what is under it', () => {
    expect(categoryWithChildren('Linux', ['Linux', 'Linux/Debian', 'Linuxes'], true)).toEqual(['Linux', 'Linux/Debian'])
    expect(categoryWithChildren('Linux', ['Linux', 'Linux/Debian'], false)).toEqual(['Linux'])
  })
})
