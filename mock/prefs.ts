/**
 * app/preferences: the full key set qBittorrent 5.0 answers (AppController::preferencesAction), mostly at their
 * defaults, with a few values a lived-in install would have (paths, queue sizes, alternative limits, subcategories).
 * setPreferences merges only known keys, coercing values to the stored type, as the real server ignores the rest.
 */
import type { ApiProfile } from './version'

export type PrefValue = string | number | boolean | Record<string, number | string>
export type Prefs = Record<string, PrefValue>

const SMART_FILTERS = ['s(\\d+)e(\\d+)', '(\\d+)x(\\d+)', '(\\d{4}[.\\-]\\d{1,2}[.\\-]\\d{1,2})', '(\\d{1,2}[.\\-]\\d{1,2}[.\\-]\\d{4})'].join('\n')

export function defaultPreferences(): Prefs {
  return {
    // Behaviour
    locale: 'zh_CN',
    performance_warning: false,
    status_bar_external_ip: false,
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
    scan_dirs: {},
    excluded_file_names_enabled: false,
    excluded_file_names: '',
    mail_notification_enabled: false,
    mail_notification_sender: 'qBittorrent_notification@example.com',
    mail_notification_email: '',
    mail_notification_smtp: 'smtp.changeme.com',
    mail_notification_ssl_enabled: false,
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
    i2p_enabled: false,
    i2p_address: '127.0.0.1',
    i2p_port: 7656,
    i2p_mixed_mode: false,
    i2p_inbound_quantity: 3,
    i2p_outbound_quantity: 3,
    i2p_inbound_length: 3,
    i2p_outbound_length: 3,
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
    max_ratio_enabled: false,
    max_ratio: 1,
    max_seeding_time_enabled: false,
    max_seeding_time: 1440,
    max_inactive_seeding_time_enabled: false,
    max_inactive_seeding_time: 1440,
    max_ratio_act: 0,
    add_trackers_enabled: false,
    add_trackers: '',

    // RSS
    rss_refresh_interval: 30,
    rss_fetch_delay: 2,
    rss_max_articles_per_feed: 50,
    rss_processing_enabled: true,
    rss_auto_downloading_enabled: false,
    rss_download_repack_proper_episodes: true,
    rss_smart_episode_filters: SMART_FILTERS,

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
    recheck_completed_torrents: false,
    app_instance_name: '',
    refresh_interval: 1500,
    resolve_peer_countries: true,
    reannounce_when_address_changed: false,
    enable_embedded_tracker: false,
    embedded_tracker_port: 9000,
    embedded_tracker_port_forwarding: false,
    mark_of_the_web: true,
    ignore_ssl_errors: false,
    python: '',

    // Advanced: libtorrent
    bdecode_depth_limit: 100,
    bdecode_token_limit: 10_000_000,
    async_io_threads: 10,
    hashing_threads: 1,
    file_pool_size: 100,
    checking_memory_use: 32,
    disk_queue_size: 1_048_576,
    disk_io_type: 0,
    disk_io_read_mode: 1,
    disk_io_write_mode: 1,
    enable_piece_extent_affinity: false,
    enable_upload_suggestions: false,
    send_buffer_watermark: 500,
    send_buffer_low_watermark: 10,
    send_buffer_watermark_factor: 50,
    connection_speed: 30,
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
    dht_bootstrap_nodes:
      'dht.libtorrent.org:25401, dht.transmissionbt.com:6881, router.bittorrent.com:6881, router.utorrent.com:6881, dht.aelitis.com:6881',
  }
}

/** Keys qBittorrent 4.6 does not have (added in 5.0). */
const ADDED_IN_5_0 = [
  'status_bar_external_ip',
  'delete_torrent_content_files',
  'use_unwanted_folder',
  'ssl_enabled',
  'ssl_listen_port',
  'torrent_content_remove_option',
  'save_statistics_interval',
  'app_instance_name',
  'embedded_tracker_port_forwarding',
  'mark_of_the_web',
  'ignore_ssl_errors',
  'python',
  'hostname_cache_ttl',
  'announce_port',
  'dht_bootstrap_nodes',
  'rss_fetch_delay',
  'current_interface_name',
]

/** The preference set of the emulated version: 4.6 says start_paused_enabled where 5.0 says add_stopped_enabled. */
export function preferencesFor(profile: ApiProfile): Prefs {
  const p = defaultPreferences()
  if (!profile.legacy) return p
  const out: Prefs = {}
  for (const [k, v] of Object.entries(p)) {
    if (ADDED_IN_5_0.includes(k)) continue
    out[k === 'add_stopped_enabled' ? 'start_paused_enabled' : k] = v
  }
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

/**
 * Merges `changes` (the parsed `json` parameter) into `prefs`. Returns the keys that took a new value. The WebUI
 * password is write-only: it comes back separately and is never stored among the readable preferences.
 */
export function mergePreferences(prefs: Prefs, changes: Record<string, unknown>): { changed: string[]; password?: string } {
  const changed: string[] = []
  let password: string | undefined
  for (const [k, v] of Object.entries(changes)) {
    if (k === 'web_ui_password') {
      if (typeof v === 'string' && v.length >= 6) password = v
      continue
    }
    const old = prefs[k]
    if (old === undefined) continue
    const next = coerce(old, v)
    if (next === undefined) continue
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
