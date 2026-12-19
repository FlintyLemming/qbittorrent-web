import { afterEach, describe, expect, it, vi } from 'vitest'
import type { Tracker } from '~/api/types'
import { setApiVersion } from '~/api/version'
import { infoRows, showsAvailability } from '~/pages/torrents/details/general'
import { emptyPeers, isI2P, mergePeers, peerText, shortI2P, sortPeers } from '~/pages/torrents/details/peers'
import { availabilityRuns, availabilityText } from '~/pages/torrents/details/pieces'
import { editTrackerEntry, pieceAvailability, reannounceTrackers } from '~/pages/torrents/details/requests'
import {
  announceIn,
  endpointKey,
  parseTier,
  sortTrackers,
  trackerChange,
  trackerOrder,
  trackerRows,
  trackerStatus,
  type TrackerEntry,
} from '~/pages/torrents/details/trackers'
import { fakeServer } from './fakeServer'

afterEach(() => {
  setApiVersion('2.11.0')
  vi.unstubAllGlobals()
})

const DEST = 'ukeu3k5oycgaauneqgtnvselmt4yemvoilkln7jpvamvfx7dnkdq.b32.i2p'

const tracker = (url: string, more: Partial<TrackerEntry> = {}): TrackerEntry => ({
  url,
  tier: 0,
  status: 2,
  num_peers: 1,
  num_seeds: 1,
  num_leeches: 0,
  num_downloaded: 0,
  msg: '',
  ...more,
})
type Endpoint = NonNullable<Tracker['endpoints']>[number]
const endpoint = (name: string, bt: number, more: Partial<Endpoint> = {}): Endpoint => ({
  name,
  bt_version: bt,
  updating: false,
  status: 2,
  msg: '',
  num_peers: 3,
  num_seeds: 2,
  num_leeches: 1,
  num_downloaded: 9,
  next_announce: 1_700_000_100,
  min_announce: 1_700_000_010,
  ...more,
})

describe('tracker status (Web API 2.13: 5, 6 and the updating flag)', () => {
  it('reads 5 as a tracker error and 6 as unreachable, both as failures', () => {
    expect(trackerStatus(5)).toEqual({ key: 'details.tr.st_error', tone: 'bad' })
    expect(trackerStatus(6)).toEqual({ key: 'details.tr.st_unreachable', tone: 'bad' })
  })
  it('shows "updating" from the flag (5.3) as from status 3 (older servers)', () => {
    expect(trackerStatus(2, true).key).toBe('details.tr.st_updating')
    expect(trackerStatus(3).key).toBe('details.tr.st_updating')
    expect(trackerStatus(4, false).key).toBe('details.tr.st_not_working')
  })
})

describe('tracker rows with endpoints (Web API 2.13+)', () => {
  const list: TrackerEntry[] = [
    tracker('** [DHT] **', { tier: -1, status: 0 }),
    tracker('udp://b.example:1/announce', {
      tier: 1,
      updating: true,
      next_announce: 1_700_000_300,
      // The server's order comes from a hash table: it may differ from one answer to the next.
      endpoints: [endpoint('203.0.113.9:1', 2, { status: 6 }), endpoint('203.0.113.9:1', 1), endpoint('198.51.100.1:1', 1, { msg: 'busy' })],
    }),
    tracker('udp://a.example:1/announce', { tier: 0, next_announce: 1_700_000_200, endpoints: [] }),
  ]

  it('flattens trackers and their endpoints into keyed rows', () => {
    const rows = trackerRows(list)
    const b = rows['udp://b.example:1/announce']!
    expect(b).toMatchObject({ endpoints: 3, updating: true, tier: 1, next_announce: 1_700_000_300 })
    const ep = rows[endpointKey('udp://b.example:1/announce', { name: '203.0.113.9:1', bt_version: 2 })]!
    expect(ep).toMatchObject({ url: 'udp://b.example:1/announce', endpoint: '203.0.113.9:1', btVersion: 2, status: 6, tier: '', endpoints: 0 })
    expect(rows['udp://a.example:1/announce']!.endpoints).toBe(0)
    // Pre-2.13 trackers (no endpoints, no updating) still make plain rows.
    expect(trackerRows([tracker('http://old.example/announce', { status: 3 })])['http://old.example/announce']).toMatchObject({ endpoints: 0, updating: false, status: 3 })
  })

  it('puts the endpoints of an open tracker under it, in a stable order, and none of a closed one', () => {
    const closed = trackerOrder(list, undefined, () => false)
    expect(closed).toEqual(['** [DHT] **', 'udp://b.example:1/announce', 'udp://a.example:1/announce'])
    const open = trackerOrder(list, undefined, (u) => u === 'udp://b.example:1/announce')
    expect(open).toEqual([
      '** [DHT] **',
      'udp://b.example:1/announce',
      'endpoint|udp://b.example:1/announce|198.51.100.1:1|1',
      'endpoint|udp://b.example:1/announce|203.0.113.9:1|1',
      'endpoint|udp://b.example:1/announce|203.0.113.9:1|2',
      'udp://a.example:1/announce',
    ])
    // Sorting moves trackers with their endpoints.
    const byTier = trackerOrder(list, { col: 'tier', desc: false }, () => true)
    expect(byTier.slice(1, 3)).toEqual(['udp://a.example:1/announce', 'udp://b.example:1/announce'])
    expect(byTier.slice(3).every((k) => k.startsWith('endpoint|udp://b.example'))).toBe(true)
  })

  it('sorts by next announce', () => {
    expect(sortTrackers(list, { col: 'next', desc: false }).map((t) => t.url)).toEqual(['** [DHT] **', 'udp://a.example:1/announce', 'udp://b.example:1/announce'])
  })

  it('counts down to the next announce, and shows nothing for one not ahead', () => {
    expect(announceIn(1_700_000_090, 1_700_000_000)).toBe(90)
    expect(announceIn(1_700_000_000, 1_700_000_000)).toBeNull()
    expect(announceIn(1_600_000_000, 1_700_000_000)).toBeNull()
    expect(announceIn(0, 1_700_000_000)).toBeNull()
    expect(announceIn(undefined, 1_700_000_000)).toBeNull()
  })
})

describe('editing a tracker', () => {
  it('sends only what changed', () => {
    expect(trackerChange('udp://a/x', 0, { url: 'udp://a/x' })).toBeNull()
    expect(trackerChange('udp://a/x', 0, { url: ' udp://a/x ', tier: 0 })).toBeNull()
    expect(trackerChange('udp://a/x', 0, { url: 'udp://b/x', tier: 0 })).toEqual({ newUrl: 'udp://b/x' })
    expect(trackerChange('udp://a/x', 0, { url: 'udp://a/x', tier: 4 })).toEqual({ tier: 4 })
    expect(trackerChange('udp://a/x', '2', { url: 'udp://b/x', tier: 3 })).toEqual({ newUrl: 'udp://b/x', tier: 3 })
  })

  it('takes tiers 0–255 only', () => {
    expect(parseTier(' 7 ')).toBe(7)
    expect(parseTier('255')).toBe(255)
    expect(parseTier('256')).toBeNull()
    expect(parseTier('-1')).toBeNull()
    expect(parseTier('1.5')).toBeNull()
    expect(parseTier('')).toBeNull()
  })

  it('posts origUrl and newUrl before Web API 2.13', async () => {
    setApiVersion('2.11.2')
    const calls = fakeServer({ 'torrents/editTracker': () => '' })
    await editTrackerEntry('h', 'udp://a/x', { newUrl: 'udp://b/x' })
    expect(Object.fromEntries(calls[0]!.body)).toEqual({ hash: 'h', origUrl: 'udp://a/x', newUrl: 'udp://b/x' })
    // Nothing the old API can do (it has no tier): no request.
    await editTrackerEntry('h', 'udp://a/x', { tier: 2 })
    expect(calls).toHaveLength(1)
  })

  it('posts url with only the new URL or tier from Web API 2.13', async () => {
    setApiVersion('2.16.2')
    const calls = fakeServer({ 'torrents/editTracker': () => new Response(null, { status: 204 }) })
    await editTrackerEntry('h', 'udp://a/x', { tier: 3 })
    expect(Object.fromEntries(calls[0]!.body)).toEqual({ hash: 'h', url: 'udp://a/x', tier: '3' })
    await editTrackerEntry('h', 'udp://a/x', { newUrl: 'udp://b/x' })
    expect(Object.fromEntries(calls[1]!.body)).toEqual({ hash: 'h', url: 'udp://a/x', newUrl: 'udp://b/x' })
  })
})

describe('other details requests', () => {
  it('reannounces to chosen trackers with each URL percent-encoded, as the server decodes them', async () => {
    const calls = fakeServer({ 'torrents/reannounce': () => '' })
    await reannounceTrackers('h', ['udp://a.example:1/announce', 'https://t.example/ann?passkey=a%2Fb|c'])
    expect(calls[0]!.method).toBe('POST')
    expect(calls[0]!.body.get('hashes')).toBe('h')
    const urls = calls[0]!.body.get('urls')!.split('|').map(decodeURIComponent)
    expect(urls).toEqual(['udp://a.example:1/announce', 'https://t.example/ann?passkey=a%2Fb|c'])
  })

  it('reads piece availability with a GET', async () => {
    const calls = fakeServer({ 'torrents/pieceAvailability': () => [0, 1, 4] })
    expect(await pieceAvailability('h')).toEqual([0, 1, 4])
    expect(calls[0]!.method).toBe('GET')
    expect(calls[0]!.query.get('hash')).toBe('h')
  })
})

describe('I2P peers and host names', () => {
  it('merges an I2P peer (keyed by its destination, no ip / port) and removes it by that key', () => {
    const s1 = mergePeers(emptyPeers(), {
      rid: 1,
      full_update: true,
      peers: {
        [DEST]: { i2p_dest: DEST, client: 'BiglyBT', connection: 'I2P', progress: 0.5, dl_speed: 10 },
        '203.0.113.7:6881': { ip: '203.0.113.7', port: 6881, host_name: 'peer.example.net', client: 'qBittorrent' },
      },
    })
    expect(isI2P(s1.peers[DEST])).toBe(true)
    expect(peerText(s1.peers[DEST], DEST)).toBe(DEST)
    expect(peerText(s1.peers['203.0.113.7:6881'], '203.0.113.7:6881')).toBe('203.0.113.7:6881')
    const s2 = mergePeers(s1, { rid: 2, peers: { [DEST]: { dl_speed: 99 } } })
    expect(s2.peers[DEST]).toMatchObject({ i2p_dest: DEST, client: 'BiglyBT', dl_speed: 99 })
    const s3 = mergePeers(s2, { rid: 3, peers_removed: [DEST] })
    expect(Object.keys(s3.peers)).toEqual(['203.0.113.7:6881'])
  })

  it('sorts I2P peers after IP ones and by contribution (Web API 2.16)', () => {
    const s = mergePeers(emptyPeers(), {
      rid: 1,
      full_update: true,
      peers: {
        [DEST]: { i2p_dest: DEST, contribution: 0.9 },
        '[2001:db8::1]:1': { ip: '2001:db8::1', port: 1, contribution: 0.1 },
        '10.0.0.1:1': { ip: '10.0.0.1', port: 1 },
      } as never,
    })
    expect(sortPeers(s.peers, undefined)).toEqual(['10.0.0.1:1', '[2001:db8::1]:1', DEST])
    expect(sortPeers(s.peers, { col: 'contribution', desc: true })).toEqual([DEST, '[2001:db8::1]:1', '10.0.0.1:1'])
  })

  it('shortens long destinations only', () => {
    expect(shortI2P(DEST)).toBe('ukeu3k5o…dnkdq.b32.i2p')
    expect(shortI2P('short.b32.i2p')).toBe('short.b32.i2p')
    expect(shortI2P('a'.repeat(40))).toBe('aaaaaaaa…aaaaa')
  })
})

describe('availability (Web API 2.15.1)', () => {
  it('shades columns by the share of the best-covered piece and leaves pieces nobody has empty', () => {
    // One column a piece.
    expect(availabilityRuns([4, 4, 2, 0, 1], 5)).toEqual([
      { start: 0, end: 2, state: 2, alpha: 1 },
      { start: 2, end: 3, state: 2, alpha: 0.5 },
      { start: 4, end: 5, state: 2, alpha: 0.25 },
    ])
    // Two pieces a column: the average.
    expect(availabilityRuns([4, 0, 4, 4], 2)).toEqual([
      { start: 0, end: 1, state: 2, alpha: 0.5 },
      { start: 1, end: 2, state: 2, alpha: 1 },
    ])
    // A piece one peer of many has never disappears.
    expect(availabilityRuns([100, 1], 2)[1]!.alpha).toBeGreaterThan(0)
    expect(availabilityRuns([0, 0], 4)).toEqual([])
    expect(availabilityRuns([], 4)).toEqual([])
  })

  it('formats the average copies, blank when unknown', () => {
    expect(availabilityText(1.23456)).toBe('1.235')
    expect(availabilityText(-1)).toBe('')
    expect(availabilityText(undefined)).toBe('')
  })

  it('is shown for an incomplete torrent that runs, as qBittorrent does', () => {
    expect(showsAvailability({ state: 'downloading', progress: 0.4, has_metadata: true })).toBe(true)
    expect(showsAvailability({ state: 'stalledDL', progress: 0.4 })).toBe(true)
    expect(showsAvailability({ state: 'stoppedDL', progress: 0.4 })).toBe(false)
    expect(showsAvailability({ state: 'queuedDL', progress: 0.4 })).toBe(false)
    expect(showsAvailability({ state: 'checkingDL', progress: 0.4 })).toBe(false)
    expect(showsAvailability({ state: 'missingFiles', progress: 0.4 })).toBe(false)
    expect(showsAvailability({ state: 'uploading', progress: 1 })).toBe(false)
    expect(showsAvailability({ state: 'metaDL', progress: 0, has_metadata: false })).toBe(false)
    expect(showsAvailability(undefined)).toBe(false)
  })

  it('leaves "private" unknown until the metadata is in', () => {
    const priv = (torrent: object) => infoRows({ torrent: torrent as never }).find((r) => r.label === 'details.g.private')!.value
    expect(priv({ has_metadata: false, private: null })).toBe('—')
    expect(priv({ has_metadata: true, private: true })).not.toBe('—')
  })
})
