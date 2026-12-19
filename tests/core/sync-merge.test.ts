import { describe, expect, it } from 'vitest'
import { emptySyncState, mergeMainData } from '~/state/sync'

describe('mergeMainData', () => {
  it('takes a full update, adds hashes and normalises paused states', () => {
    const s = emptySyncState()
    mergeMainData(s, {
      rid: 1,
      full_update: true,
      torrents: { aa: { name: 'A', state: 'pausedDL', progress: 0.5 }, bb: { name: 'B', state: 'uploading' } },
      categories: { Linux: { name: 'Linux', savePath: '/dl/linux' } },
      tags: ['iso'],
      server_state: { dl_info_speed: 100 },
    })
    expect(s.rid).toBe(1)
    expect(s.ready).toBe(true)
    expect(s.torrents.aa).toMatchObject({ hash: 'aa', name: 'A', state: 'stoppedDL', progress: 0.5 })
    expect(s.torrents.bb!.state).toBe('uploading')
    expect(s.categories.Linux!.savePath).toBe('/dl/linux')
    expect(s.tags).toEqual(['iso'])
    expect(s.server.dl_info_speed).toBe(100)
    expect(s.hasTrackerMap).toBe(false)
  })

  it('merges partial updates field by field and applies removals', () => {
    const s = emptySyncState()
    mergeMainData(s, { rid: 1, full_update: true, torrents: { aa: { name: 'A', state: 'downloading', dlspeed: 5 } }, tags: ['x', 'y'] })
    const before = s.torrents.aa
    mergeMainData(s, { rid: 2, torrents: { aa: { dlspeed: 9 }, cc: { name: 'C', state: 'stalledUP' } }, tags_removed: ['x'], tags: ['z'] })
    expect(s.torrents.aa).toBe(before)
    expect(s.torrents.aa).toMatchObject({ name: 'A', state: 'downloading', dlspeed: 9 })
    expect(s.torrents.cc!.hash).toBe('cc')
    expect(s.tags).toEqual(['y', 'z'])
    mergeMainData(s, { rid: 3, torrents_removed: ['aa'], categories_removed: ['none'] })
    expect(Object.keys(s.torrents)).toEqual(['cc'])
  })

  it('keeps the tracker map of API 2.10+', () => {
    const s = emptySyncState()
    mergeMainData(s, { rid: 1, full_update: true, trackers: { 'udp://t.example:80/announce': ['aa'] } })
    expect(s.hasTrackerMap).toBe(true)
    mergeMainData(s, { rid: 2, trackers: { 'https://t2.example/announce': ['bb'] }, trackers_removed: ['udp://t.example:80/announce'] })
    expect(s.trackers).toEqual({ 'https://t2.example/announce': ['bb'] })
  })

  it('starts over on a later full update', () => {
    const s = emptySyncState()
    mergeMainData(s, { rid: 1, full_update: true, torrents: { aa: { name: 'A', state: 'downloading' } }, tags: ['t'] })
    mergeMainData(s, { rid: 9, full_update: true, torrents: { bb: { name: 'B', state: 'downloading' } } })
    expect(Object.keys(s.torrents)).toEqual(['bb'])
    expect(s.tags).toEqual([])
  })
})
