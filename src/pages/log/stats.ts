import type { ServerState } from '~/api/types'
import type { DictKey } from '~/i18n'
import { formatRatio, formatSize } from '~/lib/format'

export interface StatItem {
  label: DictKey
  value: string
}

export interface StatGroup {
  id: string
  title: DictKey
  items: StatItem[]
}

export interface StatFormat {
  /** A count (peers, jobs, nodes) in the reader's number style. */
  count: (n: number) => string
  /** A time in milliseconds ("12 ms"). */
  ms: (n: number) => string
}

const finite = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v)

/** Cache figures arrive as strings of a percentage ("23" or "23.5"): shown as qBittorrent's own WebUI does, with a "%". */
export function percentText(v: unknown): string {
  const n = typeof v === 'string' && v.trim() !== '' ? Number(v) : v
  return finite(n) ? `${n}%` : '—'
}

/** global_ratio is a string ("1.23"); anything unreadable shows as "—". */
export function ratioText(v: unknown): string {
  const n = typeof v === 'string' && v.trim() !== '' ? Number(v) : v
  return finite(n) ? formatRatio(n) : '—'
}

const size = (v: unknown): string => (finite(v) ? formatSize(v) : '—')

/**
 * The figures of qBittorrent's Statistics dialog (user, performance, cache), plus this session's totals, from the live
 * server state of sync/maindata. The two long groups come first, so the cards pair up by height in two columns.
 */
export function statGroups(s: ServerState, f: StatFormat): StatGroup[] {
  const count = (v: unknown) => (finite(v) ? f.count(v) : '—')
  return [
    {
      id: 'user',
      title: 'log.stats_user',
      items: [
        { label: 'log.stats_alltime_dl', value: size(s.alltime_dl) },
        { label: 'log.stats_alltime_ul', value: size(s.alltime_ul) },
        { label: 'log.stats_ratio', value: ratioText(s.global_ratio) },
        { label: 'log.stats_waste', value: size(s.total_wasted_session) },
        { label: 'log.stats_peers', value: count(s.total_peer_connections) },
      ],
    },
    {
      id: 'perf',
      title: 'log.stats_perf',
      items: [
        { label: 'log.stats_write_overload', value: percentText(s.write_cache_overload) },
        { label: 'log.stats_read_overload', value: percentText(s.read_cache_overload) },
        { label: 'log.stats_io_jobs', value: count(s.queued_io_jobs) },
        { label: 'log.stats_avg_queue', value: finite(s.average_time_queue) ? f.ms(s.average_time_queue) : '—' },
        { label: 'log.stats_queued_size', value: size(s.total_queued_size) },
      ],
    },
    {
      id: 'session',
      title: 'log.stats_session',
      items: [
        { label: 'log.stats_session_dl', value: size(s.dl_info_data) },
        { label: 'log.stats_session_ul', value: size(s.up_info_data) },
        { label: 'log.stats_dht', value: count(s.dht_nodes) },
      ],
    },
    {
      id: 'cache',
      title: 'log.stats_cache',
      items: [
        { label: 'log.stats_read_hits', value: percentText(s.read_cache_hits) },
        { label: 'log.stats_buffers', value: size(s.total_buffers_size) },
      ],
    },
  ]
}
