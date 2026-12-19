import type { FieldDef, Opt, Section } from '../model'

const sel = (id: string, values: readonly string[], extra: Partial<FieldDef> = {}): FieldDef => ({
  id,
  kind: 'select',
  options: values.map((v): Opt => ({ value: v, label: `o.${id}.${v}` })),
  ...extra,
})

const num = (id: string, extra: Partial<FieldDef> = {}): FieldDef => ({ id, kind: 'number', min: 0, ...extra })
const sw = (id: string, extra: Partial<FieldDef> = {}): FieldDef => ({ id, kind: 'switch', ...extra })

/** 高级: qBittorrent's and libtorrent's tuning, as in the options dialog's Advanced page. */
export const advanced: readonly Section[] = [
  {
    id: 'qbt',
    warn: 'advanced_warn',
    fields: [
      sel('resume_data_storage_type', ['Legacy', 'SQLite'], { restart: true }),
      sel('torrent_content_remove_option', ['Delete', 'MoveToTrash']),
      // libtorrent 2, and only where qBittorrent can enforce it.
      num('memory_working_set_limit', { unit: 'mib', min: 1, lt: '2', notOn: ['linux', 'macos'] }),
      { id: 'current_network_interface', kind: 'select', source: 'interfaces' },
      { id: 'current_interface_address', kind: 'select', source: 'addresses' },
      num('save_resume_data_interval', { unit: 'min', help: 'h.zero_off' }),
      num('save_statistics_interval', { unit: 'min', help: 'h.zero_off' }),
      num('torrent_file_size_limit', { unit: 'mib', factor: 1024 * 1024, min: 1 }),
      sw('confirm_torrent_recheck'),
      sw('recheck_completed_torrents'),
      { id: 'app_instance_name', kind: 'text' },
      num('refresh_interval', { unit: 'ms', min: 30 }),
      // 5.2+
      sw('resolve_peer_host_names'),
      sw('resolve_peer_countries'),
      // 5.3+: qBittorrent's own interfaces ask first.
      sw('confirm_remove_all_tags'),
      sw('confirm_remove_tracker_from_all_torrents'),
      sw('reannounce_when_address_changed'),
      sw('enable_embedded_tracker'),
      num('embedded_tracker_port', { min: 1, max: 65535, dependsOn: 'enable_embedded_tracker' }),
      sw('embedded_tracker_port_forwarding', { dependsOn: 'enable_embedded_tracker' }),
      sw('mark_of_the_web', { onlyOn: ['macos', 'windows'] }),
      sw('ignore_ssl_errors'),
      // 5.0+
      { id: 'python_executable_path', kind: 'path', pathMode: 'files', help: true, restart: true },
      // 5.3+
      sw('start_paused'),
      num('shutdown_timeout', { unit: 's', min: -1, help: 'h.neg_unlimited' }),
    ],
  },
  {
    id: 'lt',
    fields: [
      num('bdecode_depth_limit', { min: 1 }),
      num('bdecode_token_limit', { min: 1 }),
      num('async_io_threads', { min: 1, max: 1024 }),
      num('hashing_threads', { min: 1, max: 1024, lt: '2' }),
      num('file_pool_size', { min: 1 }),
      num('checking_memory_use', { unit: 'mib', min: 1, max: 1024 }),
      // libtorrent 1.2 only.
      num('disk_cache', { unit: 'mib', min: -1, help: true, ltBelow: '2' }),
      num('disk_cache_ttl', { unit: 's', min: 1, ltBelow: '2' }),
      num('disk_queue_size', { unit: 'kib', factor: 1024, min: 1 }),
      sel('disk_io_type', ['0', '1', '2', '3'], { restart: true, lt: '2' }),
      sel('disk_io_read_mode', ['0', '1']),
      sel('disk_io_write_mode', ['0', '1', '2']),
      // 4.3 and older: one switch for the OS cache.
      sw('enable_os_cache', { unless: 'disk_io_read_mode' }),
      sw('enable_coalesce_read_write', { ltBelow: '2' }),
      sw('enable_piece_extent_affinity'),
      sw('enable_upload_suggestions'),
      num('send_buffer_watermark', { unit: 'kib', min: 1 }),
      num('send_buffer_low_watermark', { unit: 'kib', min: 1 }),
      num('send_buffer_watermark_factor', { unit: 'pct', min: 1 }),
      num('connection_speed'),
      // 5.3+
      sw('seeding_outgoing_connections'),
      num('socket_send_buffer_size', { unit: 'kib', factor: 1024, help: 'h.zero_default' }),
      num('socket_receive_buffer_size', { unit: 'kib', factor: 1024, help: 'h.zero_default' }),
      num('socket_backlog_size', { min: 1 }),
      num('outgoing_ports_min', { max: 65535, help: 'h.zero_off' }),
      num('outgoing_ports_max', { max: 65535, help: 'h.zero_off' }),
      num('upnp_lease_duration', { unit: 's', help: true }),
      num('peer_tos', { max: 255 }),
      sel('utp_tcp_mixed_mode', ['0', '1']),
      num('hostname_cache_ttl', { unit: 's' }),
      sw('idn_support_enabled'),
      sw('enable_multi_connections_from_same_ip'),
      // 5.3+, libtorrent 2.0.13+
      sw('enable_multi_connections_from_same_peer_id', { lt: '2.0.13' }),
      sw('validate_https_tracker_certificate'),
      sw('ssrf_mitigation'),
      sw('block_peers_on_privileged_ports'),
      sel('upload_slots_behavior', ['0', '1']),
      sel('upload_choking_algorithm', ['0', '1', '2']),
      sw('announce_to_all_trackers'),
      sw('announce_to_all_tiers'),
      { id: 'announce_ip', kind: 'text', mono: true, restart: true },
      num('announce_port', { max: 65535, help: true, restart: true }),
      num('max_concurrent_http_announces', { min: 1 }),
      num('stop_tracker_timeout', { unit: 's', help: 'h.zero_off' }),
      num('peer_turnover', { unit: 'pct', max: 100 }),
      num('peer_turnover_cutoff', { unit: 'pct', max: 100 }),
      num('peer_turnover_interval', { unit: 's' }),
      num('request_queue_size', { min: 1 }),
      // 5.3+
      num('max_outstanding_block_requests', { min: 1 }),
      { id: 'dht_bootstrap_nodes', kind: 'text', mono: true, help: true },
      // 5.3+, libtorrent 2.1+: "host:port".
      { id: 'webtorrent_stun_server', kind: 'text', mono: true, lt: '2.1' },
      num('i2p_inbound_quantity', { min: 1, max: 16, dependsOn: 'i2p_enabled', lt: '2' }),
      num('i2p_outbound_quantity', { min: 1, max: 16, dependsOn: 'i2p_enabled', lt: '2' }),
      num('i2p_inbound_length', { max: 7, dependsOn: 'i2p_enabled', lt: '2' }),
      num('i2p_outbound_length', { max: 7, dependsOn: 'i2p_enabled', lt: '2' }),
      // 5.3+, libtorrent 2.0.12+
      num('i2p_inbound_length_variance', { min: -7, max: 7, dependsOn: 'i2p_enabled', lt: '2.0.12' }),
      num('i2p_outbound_length_variance', { min: -7, max: 7, dependsOn: 'i2p_enabled', lt: '2.0.12' }),
    ],
    checks: [
      {
        ids: ['outgoing_ports_min', 'outgoing_ports_max'],
        target: 'outgoing_ports_max',
        test: (get) => {
          const lo = Number(get('outgoing_ports_min')?.text)
          const hi = Number(get('outgoing_ports_max')?.text)
          return lo > 0 && hi > 0 && hi < lo ? { key: 'err.ports_order' } : null
        },
      },
    ],
  },
]
