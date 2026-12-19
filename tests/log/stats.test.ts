import { describe, expect, it } from 'vitest'
import { percentText, ratioText, statGroups } from '~/pages/log/stats'
import { emptyServerState } from '~/state/sync'
import { viewOf } from '~/pages/log/views'

const fmt = { count: (n: number) => `#${n}`, ms: (n: number) => `${n} ms` }

describe('statistics', () => {
  it('formats cache percentages and ratios from their string form', () => {
    expect(percentText('23')).toBe('23%')
    expect(percentText('0')).toBe('0%')
    expect(percentText('')).toBe('—')
    expect(percentText(undefined)).toBe('—')
    expect(ratioText('1.2345')).toBe('1.23')
    expect(ratioText('-1')).toBe('—')
    expect(ratioText('abc')).toBe('—')
  })

  it('lays out qBittorrent’s statistics and the session totals', () => {
    const s = {
      ...emptyServerState(),
      alltime_dl: 5 * 1024 ** 3,
      alltime_ul: 1536,
      global_ratio: '0.50',
      total_wasted_session: 0,
      total_peer_connections: 42,
      read_cache_hits: '12',
      total_buffers_size: 1024 * 1024,
      write_cache_overload: '0',
      read_cache_overload: '3',
      queued_io_jobs: 7,
      average_time_queue: 15,
      total_queued_size: 2048,
      dl_info_data: 3 * 1024,
      up_info_data: 0,
      dht_nodes: 380,
    }
    const groups = statGroups(s, fmt)
    expect(groups.map((g) => g.id)).toEqual(['user', 'perf', 'session', 'cache'])
    const value = (label: string) => groups.flatMap((g) => g.items).find((i) => i.label === label)?.value
    expect(value('log.stats_alltime_dl')).toBe('5.00 GiB')
    expect(value('log.stats_alltime_ul')).toBe('1.5 KiB')
    expect(value('log.stats_ratio')).toBe('0.50')
    expect(value('log.stats_waste')).toBe('0 B')
    expect(value('log.stats_peers')).toBe('#42')
    expect(value('log.stats_read_hits')).toBe('12%')
    expect(value('log.stats_buffers')).toBe('1.00 MiB')
    expect(value('log.stats_read_overload')).toBe('3%')
    expect(value('log.stats_io_jobs')).toBe('#7')
    expect(value('log.stats_avg_queue')).toBe('15 ms')
    expect(value('log.stats_queued_size')).toBe('2.0 KiB')
    expect(value('log.stats_session_dl')).toBe('3.0 KiB')
    expect(value('log.stats_dht')).toBe('#380')
  })

  it('shows a dash for figures an older server does not send', () => {
    const s = { ...emptyServerState(), queued_io_jobs: undefined as unknown as number }
    const v = statGroups(s, fmt).flatMap((g) => g.items).find((i) => i.label === 'log.stats_io_jobs')?.value
    expect(v).toBe('—')
  })
})

describe('log routes', () => {
  it('maps the sub-path to a view', () => {
    expect(viewOf('')).toBe('main')
    expect(viewOf('main')).toBe('main')
    expect(viewOf('peers')).toBe('peers')
    expect(viewOf('stats/extra')).toBe('stats')
    expect(viewOf('nope')).toBe('main')
  })
})
