import type { Cond, Opt, Section } from '../model'

/**
 * What happens when a seeding limit is reached: max_ratio_act is ShareLimitAction as a number on every version (4.6 to
 * 5.3: 0 stop, 1 remove, 2 super seeding, 3 remove with files), listed in the order of qBittorrent's own select. 4.x's
 * "pause" is 5.0's "stop": 停止 in both.
 */
const SHARE_ACTIONS: readonly Opt[] = [
  { value: '0', label: 'o.share.stop' },
  { value: '1', label: 'o.share.remove' },
  { value: '3', label: 'o.share.remove_files' },
  { value: '2', label: 'o.share.super' },
]

const anyLimit: Cond = { any: ['max_ratio', 'max_seeding_time', 'max_inactive_seeding_time'] }
const queued: Cond = 'queueing_enabled'

/** BitTorrent: privacy, queueing, seeding limits and trackers added to new torrents. */
export const bittorrent: readonly Section[] = [
  {
    id: 'privacy',
    fields: [
      { id: 'dht', kind: 'switch' },
      { id: 'pex', kind: 'switch' },
      { id: 'lsd', kind: 'switch' },
      {
        id: 'encryption',
        kind: 'select',
        options: [
          { value: '0', label: 'o.encryption.0' },
          { value: '1', label: 'o.encryption.1' },
          { value: '2', label: 'o.encryption.2' },
        ],
      },
      { id: 'anonymous_mode', kind: 'switch', help: true },
    ],
  },
  {
    id: 'queue',
    fields: [
      { id: 'max_active_checking_torrents', kind: 'number', min: -1, help: 'h.neg_unlimited' },
      { id: 'queueing_enabled', kind: 'switch' },
      { id: 'max_active_downloads', kind: 'number', min: -1, help: 'h.neg_unlimited', dependsOn: queued },
      { id: 'max_active_uploads', kind: 'number', min: -1, help: 'h.neg_unlimited', dependsOn: queued },
      { id: 'max_active_torrents', kind: 'number', min: -1, help: 'h.neg_unlimited', dependsOn: queued },
      { id: 'dont_count_slow_torrents', kind: 'switch', dependsOn: queued },
      {
        id: 'slow_torrent_dl_rate_threshold',
        kind: 'number',
        unit: 'kibs',
        min: 0,
        dependsOn: [queued, 'dont_count_slow_torrents'],
      },
      {
        id: 'slow_torrent_ul_rate_threshold',
        kind: 'number',
        unit: 'kibs',
        min: 0,
        dependsOn: [queued, 'dont_count_slow_torrents'],
      },
      {
        id: 'slow_torrent_inactive_timer',
        kind: 'number',
        unit: 's',
        min: 1,
        dependsOn: [queued, 'dont_count_slow_torrents'],
      },
    ],
  },
  {
    // A limit turned on sends its value with its flag: qBittorrent up to 5.1 reads the value only beside a true flag
    // (and takes 0 without it), 5.2+ reads the flag only when it is false and otherwise sets the value. Turned off, the
    // flag goes alone. See toApi's 'limit' case.
    id: 'seeding',
    fields: [
      { id: 'max_ratio', kind: 'limit', enableKey: 'max_ratio_enabled', float: true, min: 0, max: 9998, offText: '1' },
      { id: 'max_seeding_time', kind: 'limit', enableKey: 'max_seeding_time_enabled', unit: 'min', min: 0, max: 525600, offText: '1440' },
      {
        id: 'max_inactive_seeding_time',
        kind: 'limit',
        enableKey: 'max_inactive_seeding_time_enabled',
        unit: 'min',
        min: 0,
        max: 525600,
        offText: '1440',
      },
      // 5.3+: whether one limit reached is enough or all must be (ShareLimitsMode's names).
      {
        id: 'share_limits_mode',
        kind: 'select',
        options: [
          { value: 'MatchAny', label: 'o.share_mode.MatchAny' },
          { value: 'MatchAll', label: 'o.share_mode.MatchAll' },
        ],
        dependsOn: anyLimit,
      },
      { id: 'max_ratio_act', kind: 'select', options: SHARE_ACTIONS, dependsOn: anyLimit },
    ],
  },
  {
    id: 'trackers',
    fields: [
      { id: 'add_trackers_enabled', kind: 'switch' },
      { id: 'add_trackers', kind: 'textarea', help: true, rows: 5, mono: true, dependsOn: 'add_trackers_enabled' },
      // 5.1+: a list fetched from a URL and added as well.
      { id: 'add_trackers_from_url_enabled', kind: 'switch' },
      { id: 'add_trackers_url', kind: 'text', mono: true, required: true, dependsOn: 'add_trackers_from_url_enabled' },
      { id: 'add_trackers_url_list', kind: 'readonly', rows: 4, dependsOn: 'add_trackers_from_url_enabled' },
    ],
  },
]
