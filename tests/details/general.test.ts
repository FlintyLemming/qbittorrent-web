import { describe, expect, it } from 'vitest'
import type { Torrent, TorrentProperties } from '~/api/types'
import { infoRows, linkify, transferRows, type InfoRow } from '~/pages/torrents/details/general'

const labels = { d: 'd', h: 'h', m: 'm', s: 's' }
const byLabel = (rows: InfoRow[]) => Object.fromEntries(rows.map((r) => [r.label, r]))

const props = (more: Partial<TorrentProperties> = {}): TorrentProperties => ({
  addition_date: 1_700_000_000,
  comment: '',
  completion_date: -1,
  created_by: 'mktorrent 1.1',
  creation_date: 1_690_000_000,
  dl_limit: -1,
  dl_speed: 2048,
  dl_speed_avg: 1024,
  eta: 3600,
  last_seen: -1,
  nb_connections: 12,
  nb_connections_limit: 100,
  peers: 4,
  peers_total: 50,
  piece_size: 4 * 1024 * 1024,
  pieces_have: 10,
  pieces_num: 100,
  reannounce: 125,
  save_path: '/dl',
  seeding_time: 0,
  seeds: 3,
  seeds_total: 20,
  share_ratio: 0.5,
  time_elapsed: 90,
  total_downloaded: 1024 * 1024,
  total_downloaded_session: 1024,
  total_size: 400 * 1024 * 1024,
  total_uploaded: 0,
  total_uploaded_session: 0,
  total_wasted: 0,
  up_limit: 0,
  up_speed: 0,
  up_speed_avg: 0,
  ...more,
})

describe('transferRows', () => {
  it('formats the transfer figures with their secondary values', () => {
    const r = byLabel(transferRows({ props: props() }, labels))
    expect(r['details.g.time_active']!.value).toBe('1m 30s')
    expect(r['details.g.eta']!.value).toBe('1h')
    expect(r['details.g.connections']!.value).toContain('12')
    expect(r['details.g.connections']!.value).toContain('100')
    expect(r['details.g.downloaded']!.value).toContain('1.00 MiB')
    expect(r['details.g.downloaded']!.value).toContain('1.0 KiB')
    expect(r['details.g.seeds']!.value).toContain('20')
    expect(r['details.g.dl_speed']!.value).toContain('2.0 KiB/s')
    expect(r['details.g.dl_limit']!.value).toBe('∞')
    expect(r['details.g.ratio']!.value).toBe('0.50')
    expect(r['details.g.reannounce']!.value).toBe('2m 5s')
    expect(r['details.g.popularity']).toBeUndefined()
  })

  it('prefers the live sync fields and shows dashes before anything has loaded', () => {
    const torrent = { dlspeed: 4096, num_seeds: 7, num_complete: -1, popularity: 1.234, seeding_time: 60, time_active: 120 } as Torrent
    const r = byLabel(transferRows({ props: props(), torrent }, labels))
    expect(r['details.g.dl_speed']!.value).toContain('4.0 KiB/s')
    expect(r['details.g.seeds']!.value).toBe('7')
    expect(r['details.g.popularity']!.value).toBe('1.23')
    expect(r['details.g.time_active']!.value).toContain('1m')
    const empty = byLabel(transferRows({}, labels))
    expect(empty['details.g.eta']!.value).toBe('—')
    expect(empty['details.g.connections']!.value).toBe('—')
  })
})

describe('infoRows', () => {
  it('lists the torrent facts, hashes copyable and wide', () => {
    const rows = infoRows({ props: props({ infohash_v1: 'abc', comment: 'see https://example.org', is_private: true, download_path: '' }) })
    const r = byLabel(rows)
    expect(r['details.g.total_size']!.value).toBe('400.0 MiB')
    expect(r['details.g.pieces']!.value).toContain('100')
    expect(r['details.g.pieces']!.value).toContain('4.00 MiB')
    expect(r['details.g.hash_v1']).toMatchObject({ value: 'abc', mono: true, copy: true, wide: true })
    expect(r['details.g.hash_v2']).toMatchObject({ value: '—', copy: false })
    expect(r['details.g.completed_on']!.value).toBe('—')
    expect(r['details.g.comment']!.links).toBe(true)
    expect(r['details.g.download_path']).toBeUndefined()
    expect(r['details.g.private']!.value).not.toBe('—')
  })
})

describe('linkify', () => {
  it('makes http(s) URLs links and leaves the rest as text', () => {
    expect(linkify('Home: https://example.org/a_(b). Mirror http://m.example/x，谢谢')).toEqual([
      { text: 'Home: ' },
      { text: 'https://example.org/a_(b)', href: 'https://example.org/a_(b)' },
      { text: '. Mirror ' },
      { text: 'http://m.example/x', href: 'http://m.example/x' },
      { text: '，谢谢' },
    ])
  })

  it('never links other schemes', () => {
    expect(linkify('javascript:alert(1) data:text/html,x ftp://x')).toEqual([{ text: 'javascript:alert(1) data:text/html,x ftp://x' }])
    expect(linkify('')).toEqual([])
    expect(linkify('(see http://a.example/x)')).toEqual([{ text: '(see ' }, { text: 'http://a.example/x', href: 'http://a.example/x' }, { text: ')' }])
  })
})

describe('sentinels', () => {
  it('reads -1 limits as unlimited, 8640000 as an endless ETA, -1 / 0 / 4294967295 dates as none', () => {
    const r = byLabel(transferRows({ props: props({ dl_limit: -1, up_limit: -1, eta: 8640000, last_seen: -1 }) }, labels))
    expect(r['details.g.dl_limit']!.value).toBe('∞')
    expect(r['details.g.up_limit']!.value).toBe('∞')
    expect(r['details.g.eta']!.value).toBe('∞')
    expect(r['details.g.last_seen']!.value).toBe('从未')
    expect(byLabel(transferRows({ props: props({ last_seen: 0xffffffff }) }, labels))['details.g.last_seen']!.value).toBe('从未')
    for (const completion_date of [-1, 0, 0xffffffff]) {
      expect(byLabel(infoRows({ props: props({ completion_date }) }))['details.g.completed_on']!.value).toBe('—')
    }
    expect(byLabel(infoRows({ props: props({ completion_date: 1_700_000_000 }) }))['details.g.completed_on']!.value).toMatch(/^\d{4}-/)
  })

  it('shows unknown counts and a torrent without metadata as dashes', () => {
    const r = byLabel(infoRows({ props: props({ total_size: -1, pieces_num: -1, pieces_have: -1, piece_size: -1 }) }))
    expect(r['details.g.total_size']!.value).toBe('—')
    expect(r['details.g.pieces']!.value).toBe('—')
    const tr = byLabel(transferRows({ props: props({ seeds_total: -1, peers_total: -1, nb_connections_limit: -1, reannounce: -1 }) }, labels))
    expect(tr['details.g.seeds']!.value).toBe('3')
    expect(tr['details.g.peers']!.value).toBe('4')
    expect(tr['details.g.connections']!.value).toBe('12')
    expect(tr['details.g.reannounce']!.value).toBe('—')
  })
})
