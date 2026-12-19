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
      num('memory_working_set_limit', { unit: 'mib', min: 1 }),
      { id: 'current_network_interface', kind: 'select', source: 'interfaces' },
      { id: 'current_interface_address', kind: 'select', source: 'addresses' },
      num('save_resume_data_interval', { unit: 'min', help: 'h.zero_off' }),
      num('save_statistics_interval', { unit: 'min', help: 'h.zero_off' }),
      num('torrent_file_size_limit', { unit: 'mib', factor: 1024 * 1024, min: 1 }),
      sw('confirm_torrent_recheck'),
      sw('recheck_completed_torrents'),
      { id: 'app_instance_name', kind: 'text' },
      num('refresh_interval', { unit: 'ms', min: 30 }),
      sw('resolve_peer_countries'),
      // 5.1+
      sw('resolve_peer_host_names'),
      sw('reannounce_when_address_changed'),
      sw('enable_embedded_tracker'),
      num('embedded_tracker_port', { min: 1, max: 65535, dependsOn: 'enable_embedded_tracker' }),
      sw('embedded_tracker_port_forwarding', { dependsOn: 'enable_embedded_tracker' }),
      sw('mark_of_the_web'),
      sw('ignore_ssl_errors'),
      // "python" in the API (5.0+), "Python executable path" in the options dialog.
      { id: 'python', kind: 'path', pathMode: 'files', help: true, restart: true },
    ],
  },
  {
    id: 'lt',
    fields: [
      num('bdecode_depth_limit', { min: 1 }),
      num('bdecode_token_limit', { min: 1 }),
      num('async_io_threads', { min: 1, max: 1024 }),
      num('hashing_threads', { min: 1, max: 1024 }),
      num('file_pool_size', { min: 1 }),
      num('checking_memory_use', { unit: 'mib', min: 1, max: 1024 }),
      // libtorrent 1.2 only.
      num('disk_cache', { unit: 'mib', min: -1, help: true }),
      num('disk_cache_ttl', { unit: 's', min: 1 }),
      num('disk_queue_size', { unit: 'kib', factor: 1024, min: 1 }),
      sel('disk_io_type', ['0', '1', '2', '3'], { restart: true }),
      sel('disk_io_read_mode', ['0', '1']),
      sel('disk_io_write_mode', ['0', '1', '2']),
      // 4.3 and older: one switch for the OS cache.
      sw('enable_os_cache', { unless: 'disk_io_read_mode' }),
      sw('enable_coalesce_read_write'),
      sw('enable_piece_extent_affinity'),
      sw('enable_upload_suggestions'),
      num('send_buffer_watermark', { unit: 'kib', min: 1 }),
      num('send_buffer_low_watermark', { unit: 'kib', min: 1 }),
      num('send_buffer_watermark_factor', { unit: 'pct', min: 1 }),
      num('connection_speed'),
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
      { id: 'dht_bootstrap_nodes', kind: 'text', mono: true, help: true },
      num('i2p_inbound_quantity', { min: 1, max: 16, dependsOn: 'i2p_enabled' }),
      num('i2p_outbound_quantity', { min: 1, max: 16, dependsOn: 'i2p_enabled' }),
      num('i2p_inbound_length', { max: 7, dependsOn: 'i2p_enabled' }),
      num('i2p_outbound_length', { max: 7, dependsOn: 'i2p_enabled' }),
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
