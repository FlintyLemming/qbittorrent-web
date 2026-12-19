import { describe, expect, it } from 'vitest'
import type { Tracker } from '~/api/types'
import {
  isSpecialTracker,
  isUrl,
  parseUrlList,
  sortTrackers,
  tierText,
  TRACKER_SCHEMES,
  trackerLabel,
  trackerStatus,
  WEBSEED_SCHEMES,
} from '~/pages/torrents/details/trackers'

const tr = (url: string, tier: number | string, status: Tracker['status'], peers = 0): Tracker => ({
  url,
  tier,
  status,
  num_peers: peers,
  num_seeds: 0,
  num_leeches: 0,
  num_downloaded: -1,
  msg: '',
})

describe('trackers', () => {
  it('recognises the DHT / PeX / LSD rows', () => {
    expect(isSpecialTracker('** [DHT] **')).toBe(true)
    expect(trackerLabel('** [PeX] **')).toBe('PeX')
    expect(isSpecialTracker('udp://tracker.example.org:1337/announce')).toBe(false)
    expect(trackerLabel('http://t.example/announce')).toBe('http://t.example/announce')
  })

  it('maps statuses to labels and tones, unknown ones too', () => {
    expect(trackerStatus(2)).toEqual({ key: 'details.tr.st_working', tone: 'ok' })
    expect(trackerStatus(4).tone).toBe('bad')
    expect(trackerStatus(6).key).toBe('details.tr.st_unreachable')
    expect(trackerStatus(42).key).toBe('common.unknown')
  })

  it('shows no tier for the pseudo trackers', () => {
    expect(tierText('')).toBe('')
    expect(tierText(-1)).toBe('')
    expect(tierText(0)).toBe('0')
    expect(tierText('3')).toBe('3')
  })

  it('keeps DHT / PeX / LSD first and the server order otherwise, or sorts by a column', () => {
    const list = [tr('** [DHT] **', '', 2), tr('** [PeX] **', '', 2), tr('udp://b', 0, 4, 3), tr('udp://a', 1, 2, 9), tr('udp://c', 0, 2, 1)]
    expect(sortTrackers(list).map((t) => t.url)).toEqual(['** [DHT] **', '** [PeX] **', 'udp://b', 'udp://a', 'udp://c'])
    expect(sortTrackers(list, { col: 'url', desc: false }).map((t) => t.url)).toEqual(['** [DHT] **', '** [PeX] **', 'udp://a', 'udp://b', 'udp://c'])
    expect(sortTrackers(list, { col: 'peers', desc: true }).map((t) => t.url).slice(2)).toEqual(['udp://a', 'udp://b', 'udp://c'])
    expect(sortTrackers(list, { col: 'tier', desc: false }).map((t) => t.url).slice(2)).toEqual(['udp://b', 'udp://c', 'udp://a'])
  })

  it('parses URL lists by scheme', () => {
    const r = parseUrlList('udp://t.example:80/announce\n\n  https://t.example/announce \nfoo\nudp://t.example:80/announce\nftp://x/y', TRACKER_SCHEMES)
    expect(r.urls).toEqual(['udp://t.example:80/announce', 'https://t.example/announce'])
    expect(r.bad).toEqual(['foo', 'ftp://x/y'])
    expect(isUrl('udp://tracker.example.org:1337', TRACKER_SCHEMES)).toBe(true)
    expect(isUrl('udp://tracker.example.org:1337', WEBSEED_SCHEMES)).toBe(false)
    expect(isUrl('http://', WEBSEED_SCHEMES)).toBe(false)
  })
})
