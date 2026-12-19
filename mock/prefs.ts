/**
 * app/preferences: the full key set qBittorrent answers (AppController::preferencesAction, in its order), mostly at
 * their defaults, with a few values a lived-in install would have (paths, queue sizes, alternative limits, I2P, peer
 * host names). The set follows the emulated Web API version: 4.6.7 has 202 keys, 5.0 212, 5.1 221, 5.2 223, 5.3 241.
 * setPreferences merges only known keys, coercing values to the stored type, as the real server ignores the rest; the
 * share limits follow appcontroller.cpp's rules (a limit is -1 when disabled, `*_enabled` just says whether it is >= 0).
 */
import { API_PREFS_SHARE_RULE, compareVersions, type ApiProfile } from './version'

export type PrefValue = string | number | boolean | Record<string, number | string>
export type Prefs = Record<string, PrefValue>

const SMART_FILTERS = ['s(\\d+)e(\\d+)', '(\\d+)x(\\d+)', '(\\d{4}[.\\-]\\d{1,2}[.\\-]\\d{1,2})', '(\\d{1,2}[.\\-]\\d{1,2}[.\\-]\\d{4})'].join('\n')

/** Every key any supported version has, in qBittorrent 5.3's order (keys gone since sit where they used to be). */
export function defaultPreferences(): Prefs {
  return {
    // Behaviour
    locale: 'zh_CN',
    performance_warning: false,
    status_bar_external_ip: false,
    confirm_torrent_deletion: true,
    store_search_jobs: false,
    store_search_job_results: false,
    file_log_enabled: true,
    file_log_path: '/config/qBittorrent/logs',
    file_log_backup_enabled: true,
    file_log_max_size: 65,
    file_log_delete_old: true,
    file_log_age: 1,
    file_log_age_type: 1,
    delete_torrent_content_files: false,

    // Downloads
    torrent_content_layout: 'Original',
    add_to_top_of_queue: false,
    start_paused_enabled: false,
    add_stopped_enabled: false,
    torrent_stop_condition: 'None',
    merge_trackers: false,
    auto_delete_mode: 0,
    preallocate_all: false,
    incomplete_files_ext: false,
    use_unwanted_folder: false,
    auto_tmm_enabled: false,
    torrent_changed_tmm_enabled: true,
    save_path_changed_tmm_enabled: false,
    category_changed_tmm_enabled: false,
    use_subcategories: true,
    save_path: '/downloads',
    temp_path_enabled: false,
    temp_path: '/downloads/incomplete',
    use_category_paths_in_manual_mode: false,
    export_dir: '',
    export_dir_fin: '',
    torrent_files_backup_enabled: false,
    torrent_files_backup_dir: '',
    torrent_files_finished_backup_dir_enabled: false,
    torrent_files_finished_backup_dir: '',
    remove_torrent_file_backup: false,
    scan_dirs: {},
    excluded_file_names_enabled: false,
    excluded_file_names: '',
    mail_notification_enabled: false,
    mail_notification_sender: 'qBittorrent_notification@example.com',
    mail_notification_email: '',
    mail_notification_smtp: 'smtp.changeme.com',
    mail_notification_ssl_enabled: false,
    mail_notification_encryption_type: 'SMTPS',
    mail_notification_auth_enabled: false,
    mail_notification_username: '',
    mail_notification_password: '',
    autorun_on_torrent_added_enabled: false,
    autorun_on_torrent_added_program: '',
    autorun_enabled: false,
    autorun_program: '',

    // Connection
    listen_port: 6881,
    ssl_enabled: false,
    ssl_listen_port: 41503,
    random_port: false,
    upnp: true,
    max_connec: 500,
    max_connec_per_torrent: 100,
    max_uploads: 20,
    max_uploads_per_torrent: 4,
    // On (mixed mode), so a few I2P peers show up (Web API 2.13+ lists them).
    i2p_enabled: true,
    i2p_address: '127.0.0.1',
    i2p_port: 7656,
    i2p_mixed_mode: true,
    i2p_pex_enabled: true,
    i2p_inbound_quantity: 3,
    i2p_outbound_quantity: 3,
    i2p_inbound_length: 3,
    i2p_outbound_length: 3,
    i2p_inbound_length_variance: 0,
    i2p_outbound_length_variance: 0,
    proxy_type: 'None',
    proxy_ip: '',
    proxy_port: 8080,
    proxy_auth_enabled: false,
    proxy_username: '',
    proxy_password: '',
    proxy_hostname_lookup: true,
    proxy_bittorrent: true,
    proxy_peer_connections: false,
    proxy_rss: true,
    proxy_misc: true,
    ip_filter_enabled: false,
    ip_filter_path: '',
    ip_filter_trackers: false,
    banned_IPs: '',

    // Speed (bytes/s, 0 = unlimited)
    dl_limit: 0,
    up_limit: 5_242_880,
    alt_dl_limit: 2_097_152,
    alt_up_limit: 524_288,
    bittorrent_protocol: 0,
    limit_utp_rate: true,
    limit_tcp_overhead: false,
    limit_lan_peers: true,
    scheduler_enabled: false,
    schedule_from_hour: 8,
    schedule_from_min: 0,
    schedule_to_hour: 20,
    schedule_to_min: 0,
    scheduler_days: 0,

    // BitTorrent
    dht: true,
    pex: true,
    lsd: true,
    encryption: 0,
    anonymous_mode: false,
    max_active_checking_torrents: 1,
    queueing_enabled: true,
    max_active_downloads: 6,
    max_active_torrents: 16,
    max_active_uploads: 10,
    dont_count_slow_torrents: false,
    slow_torrent_dl_rate_threshold: 2,
    slow_torrent_ul_rate_threshold: 2,
    slow_torrent_inactive_timer: 60,
    // Share limits: -1 = none (then *_enabled is false), as the server reports them.
    max_ratio_enabled: false,
    max_ratio: -1,
    max_seeding_time_enabled: false,
    max_seeding_time: -1,
    max_inactive_seeding_time_enabled: false,
    max_inactive_seeding_time: -1,
    share_limits_mode: 'MatchAny',
    max_ratio_act: 0,
    add_trackers_enabled: false,
    add_trackers: '',
    add_trackers_from_url_enabled: false,
    add_trackers_url: '',
    add_trackers_url_list: '',

    // Web UI
    web_ui_domain_list: '*',
    web_ui_address: '*',
    web_ui_port: 8080,
    web_ui_upnp: false,
    use_https: false,
    web_ui_https_cert_path: '',
    web_ui_https_key_path: '',
    web_ui_username: 'admin',
    bypass_local_auth: false,
    bypass_auth_subnet_whitelist_enabled: false,
    bypass_auth_subnet_whitelist: '',
    web_ui_max_auth_fail_count: 5,
    // Shorter than the 3600 s default so a ban in development lifts within a minute.
    web_ui_ban_duration: 60,
    web_ui_session_timeout: 3600,
    web_ui_sessions_count_limit: 15,
    web_ui_api_key: '',
    alternative_webui_enabled: false,
    alternative_webui_path: '',
    web_ui_clickjacking_protection_enabled: true,
    web_ui_csrf_protection_enabled: true,
    web_ui_secure_cookie_enabled: true,
    web_ui_host_header_validation_enabled: true,
    web_ui_use_custom_http_headers_enabled: false,
    web_ui_custom_http_headers: '',
    web_ui_reverse_proxy_enabled: false,
    web_ui_reverse_proxies_list: '',
    dyndns_enabled: false,
    dyndns_service: 0,
    dyndns_username: '',
    dyndns_password: '',
    dyndns_domain: 'changeme.dyndns.org',

    // RSS
    rss_refresh_interval: 30,
    rss_fetch_delay: 2,
    rss_max_articles_per_feed: 50,
    rss_processing_enabled: true,
    rss_auto_downloading_enabled: false,
    rss_download_repack_proper_episodes: true,
    rss_smart_episode_filters: SMART_FILTERS,

    // Advanced: qBittorrent
    resume_data_storage_type: 'Legacy',
    torrent_content_remove_option: 'Delete',
    memory_working_set_limit: 512,
    current_network_interface: '',
    current_interface_name: '',
    current_interface_address: '',
    save_resume_data_interval: 60,
    save_statistics_interval: 15,
    torrent_file_size_limit: 104_857_600,
    confirm_torrent_recheck: true,
    recheck_completed_torrents: false,
    app_instance_name: '',
    refresh_interval: 1500,
    // On, so peers carry host names (Web API 2.15.1+); qBittorrent's default is off.
    resolve_peer_host_names: true,
    resolve_peer_countries: true,
    confirm_remove_all_tags: true,
    confirm_remove_tracker_from_all_torrents: true,
    reannounce_when_address_changed: false,
    enable_embedded_tracker: false,
    embedded_tracker_port: 9000,
    embedded_tracker_port_forwarding: false,
    mark_of_the_web: true,
    ignore_ssl_errors: false,
    python_executable_path: '',
    start_paused: false,
    shutdown_timeout: -1,

    // Advanced: libtorrent
    bdecode_depth_limit: 100,
    bdecode_token_limit: 10_000_000,
    async_io_threads: 10,
    hashing_threads: 1,
    file_pool_size: 100,
    checking_memory_use: 32,
    disk_cache: -1,
    disk_cache_ttl: 60,
    disk_queue_size: 1_048_576,
    disk_io_type: 0,
    disk_io_read_mode: 1,
    disk_io_write_mode: 1,
    enable_coalesce_read_write: false,
    enable_piece_extent_affinity: false,
    enable_upload_suggestions: false,
    send_buffer_watermark: 500,
    send_buffer_low_watermark: 10,
    send_buffer_watermark_factor: 50,
    connection_speed: 30,
    seeding_outgoing_connections: true,
    socket_send_buffer_size: 0,
    socket_receive_buffer_size: 0,
    socket_backlog_size: 30,
    outgoing_ports_min: 0,
    outgoing_ports_max: 0,
    upnp_lease_duration: 0,
    peer_tos: 4,
    utp_tcp_mixed_mode: 0,
    hostname_cache_ttl: 1200,
    idn_support_enabled: false,
    enable_multi_connections_from_same_ip: false,
    enable_multi_connections_from_same_peer_id: false,
    validate_https_tracker_certificate: true,
    ssrf_mitigation: true,
    block_peers_on_privileged_ports: false,
    upload_slots_behavior: 0,
    upload_choking_algorithm: 1,
    announce_to_all_trackers: false,
    announce_to_all_tiers: true,
    announce_ip: '',
    announce_port: 0,
    max_concurrent_http_announces: 50,
    stop_tracker_timeout: 2,
    peer_turnover: 4,
    peer_turnover_cutoff: 90,
    peer_turnover_interval: 300,
    request_queue_size: 500,
    max_outstanding_block_requests: 2000,
    dht_bootstrap_nodes:
      'dht.libtorrent.org:25401, dht.transmissionbt.com:6881, router.bittorrent.com:6881, router.utorrent.com:6881, dht.aelitis.com:6881',
    webtorrent_stun_server: 'stun.l.google.com:19302',
  }
}

/**
 * The Web API versions a key exists for: [first version that has it, first that no longer does]. From the key lists
 * of release-4.6.7 … release-5.3.0 and WebAPI_Changelog.md; keys not listed exist in every supported version.
 */
const AVAILABILITY: Record<string, [since: string | null, until?: string]> = {
  // 5.0 (start_paused_enabled became add_stopped_enabled)
  start_paused_enabled: [null, '2.11.0'],
  add_stopped_enabled: ['2.11.0'],
  app_instance_name: ['2.11.0'],
  delete_torrent_content_files: ['2.11.0'],
  dht_bootstrap_nodes: ['2.11.0'],
  mark_of_the_web: ['2.11.0'],
  python_executable_path: ['2.11.0'],
  rss_fetch_delay: ['2.11.0'],
  ssl_enabled: ['2.11.0'],
  ssl_listen_port: ['2.11.0'],
  torrent_content_remove_option: ['2.11.0'],
  use_unwanted_folder: ['2.11.0'],
  // 5.1
  add_trackers_from_url_enabled: ['2.11.3'],
  add_trackers_url: ['2.11.3'],
  add_trackers_url_list: ['2.11.3'],
  announce_port: ['2.11.3'],
  confirm_torrent_deletion: ['2.11.3'],
  confirm_torrent_recheck: ['2.11.3'],
  ignore_ssl_errors: ['2.11.3'],
  save_statistics_interval: ['2.11.3'],
  status_bar_external_ip: ['2.11.3'],
  // 5.2
  hostname_cache_ttl: ['2.11.5'],
  web_ui_api_key: ['2.14.1'],
  use_subcategories: [null, '2.15.0'],
  resolve_peer_host_names: ['2.15.1'],
  // 5.3
  share_limits_mode: ['2.15.3'],
  export_dir: [null, '2.16.0'],
  export_dir_fin: [null, '2.16.0'],
  mail_notification_ssl_enabled: [null, '2.16.0'],
  mail_notification_encryption_type: ['2.16.0'],
  torrent_files_backup_enabled: ['2.16.0'],
  torrent_files_backup_dir: ['2.16.0'],
  torrent_files_finished_backup_dir_enabled: ['2.16.0'],
  torrent_files_finished_backup_dir: ['2.16.0'],
  remove_torrent_file_backup: ['2.16.0'],
  web_ui_sessions_count_limit: ['2.16.0'],
  enable_multi_connections_from_same_peer_id: ['2.16.0'],
  seeding_outgoing_connections: ['2.16.0'],
  max_outstanding_block_requests: ['2.16.0'],
  webtorrent_stun_server: ['2.16.1'],
  store_search_jobs: ['2.16.1'],
  store_search_job_results: ['2.16.1'],
  confirm_remove_all_tags: ['2.16.2'],
  confirm_remove_tracker_from_all_torrents: ['2.16.2'],
  i2p_pex_enabled: ['2.16.2'],
  i2p_inbound_length_variance: ['2.16.2'],
  i2p_outbound_length_variance: ['2.16.2'],
  start_paused: ['2.16.2'],
  shutdown_timeout: ['2.16.2'],
}

/** Whether `key` is a preference of Web API version `api`. */
export function prefAvailable(key: string, api: string): boolean {
  const gate = AVAILABILITY[key]
  if (!gate) return true
  const [since, until] = gate
  return (since === null || compareVersions(api, since) >= 0) && (until === undefined || compareVersions(api, until) < 0)
}

/** The preference set of the emulated version. */
export function preferencesFor(profile: ApiProfile): Prefs {
  const out: Prefs = {}
  for (const [k, v] of Object.entries(defaultPreferences())) if (prefAvailable(k, profile.api)) out[k] = v
  return out
}

function coerce(old: PrefValue, v: unknown): PrefValue | undefined {
  if (typeof old === 'boolean') {
    if (typeof v === 'boolean') return v
    if (v === 'true' || v === 1) return true
    if (v === 'false' || v === 0) return false
    return undefined
  }
  if (typeof old === 'number') {
    const n = typeof v === 'number' ? v : typeof v === 'string' && v.trim() !== '' ? Number(v) : NaN
    return Number.isFinite(n) ? n : undefined
  }
  if (typeof old === 'string') return typeof v === 'string' ? v : typeof v === 'number' || typeof v === 'boolean' ? String(v) : undefined
  if (typeof v === 'object' && v !== null && !Array.isArray(v)) {
    const out: Record<string, number | string> = {}
    for (const [k, x] of Object.entries(v)) if (typeof x === 'number' || typeof x === 'string') out[k] = x
    return out
  }
  return undefined
}

/** QVariant::toBool / toReal as the server reads the JSON values (anything unreadable is false / 0). */
const toBool = (v: unknown): boolean => v === true || (typeof v === 'number' && v !== 0) || (typeof v === 'string' && v.trim().toLowerCase() === 'true')
const toNumber = (v: unknown): number => {
  const n = typeof v === 'number' ? v : typeof v === 'string' ? Number(v) : NaN
  return Number.isFinite(n) ? n : 0
}

/** The global share limits: [enabled key, value key, integer minutes?]. */
const SHARE_LIMITS: readonly [string, string, boolean][] = [
  ['max_ratio_enabled', 'max_ratio', false],
  ['max_seeding_time_enabled', 'max_seeding_time', true],
  ['max_inactive_seeding_time_enabled', 'max_inactive_seeding_time', true],
]

/**
 * Applies the share-limit part of setPreferences. From Web API 2.11.6: `*_enabled: false` sets the limit to -1,
 * otherwise a given value sets it (`*_enabled: true` alone changes nothing). Before: only `*_enabled` counts, and
 * true takes the value sent with it (0 when missing). Negative limits become -1; `*_enabled` follows the limit.
 */
function mergeShareLimits(prefs: Prefs, changes: Record<string, unknown>, api: string, changed: string[]): void {
  const modern = compareVersions(api, API_PREFS_SHARE_RULE) >= 0
  for (const [enabledKey, valueKey, minutes] of SHARE_LIMITS) {
    const has = (k: string) => Object.hasOwn(changes, k)
    let next: number | undefined
    if (modern) {
      if (has(enabledKey) && !toBool(changes[enabledKey])) next = -1
      else if (has(valueKey)) next = toNumber(changes[valueKey])
    } else if (has(enabledKey)) {
      next = toBool(changes[enabledKey]) ? toNumber(changes[valueKey]) : -1
    }
    if (next === undefined) continue
    if (minutes) next = Math.trunc(next)
    if (next < 0) next = -1
    for (const [k, v] of [
      [valueKey, next],
      [enabledKey, next >= 0],
    ] as const) {
      if (prefs[k] !== v) {
        prefs[k] = v
        changed.push(k)
      }
    }
  }
}

/** Keys setPreferences reads as an enum or a closed set of numbers: the value it falls back to for anything else. */
const ENUMS: Record<string, { values: readonly (string | number)[]; fallback: string | number }> = {
  // "Default" is not a mode of the global limits: the session turns it into MatchAny.
  share_limits_mode: { values: ['MatchAny', 'MatchAll'], fallback: 'MatchAny' },
  max_ratio_act: { values: [0, 1, 2, 3], fallback: 0 },
  mail_notification_encryption_type: { values: ['None', 'STARTTLS', 'SMTPS'], fallback: 'SMTPS' },
}

/** Web API 2.15: setPreferences refuses a WebUI password shorter than 6 characters (400), after the keys before it. */
const API_PASSWORD_LENGTH = '2.15.0'

/**
 * Merges `changes` (the parsed `json` parameter) into `prefs`, for Web API version `api`, in the order the server
 * applies them. Returns the keys that took a new value. The WebUI password is write-only: it comes back separately and
 * is never stored among the readable preferences. From 2.15 a password under 6 characters stops the merge there with
 * `error` (the keys applied before it stay, as in AppController::setPreferencesAction).
 */
export function mergePreferences(prefs: Prefs, changes: Record<string, unknown>, api: string): { changed: string[]; password?: string; error?: string } {
  const changed: string[] = []
  let password: string | undefined
  mergeShareLimits(prefs, changes, api, changed)
  const shareKeys = new Set(SHARE_LIMITS.flatMap(([a, b]) => [a, b]))
  const order = Object.keys(defaultPreferences())
  // The password comes right after the user name.
  const rank = (k: string) => (k === 'web_ui_password' ? order.indexOf('web_ui_username') + 0.5 : order.indexOf(k))
  const keys = Object.keys(changes)
    .filter((k) => rank(k) >= 0)
    .sort((a, b) => rank(a) - rank(b))
  for (const k of keys) {
    const v = changes[k]
    if (k === 'web_ui_password') {
      const pass = typeof v === 'string' ? v : typeof v === 'number' || typeof v === 'boolean' ? String(v) : ''
      if (compareVersions(api, API_PASSWORD_LENGTH) >= 0 && pass.length < 6) return { changed, password, error: 'WebUI password must be at least 6 characters long' }
      password = pass
      continue
    }
    if (shareKeys.has(k)) continue
    const old = prefs[k]
    if (old === undefined) continue
    let next = coerce(old, v)
    if (next === undefined) continue
    const e = ENUMS[k]
    if (e) {
      const value = typeof next === 'number' ? Math.trunc(next) : next
      next = (typeof value === 'string' || typeof value === 'number') && e.values.includes(value) ? value : e.fallback
    }
    if (JSON.stringify(next) !== JSON.stringify(old)) {
      prefs[k] = next
      changed.push(k)
    }
  }
  return { changed, password }
}

export const prefNum = (p: Prefs, key: string, fallback: number): number => {
  const v = p[key]
  return typeof v === 'number' ? v : fallback
}

export const prefBool = (p: Prefs, key: string): boolean => p[key] === true

export const prefStr = (p: Prefs, key: string, fallback = ''): string => {
  const v = p[key]
  return typeof v === 'string' ? v : fallback
}
