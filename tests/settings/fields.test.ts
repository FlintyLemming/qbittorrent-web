import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { enSettings } from '~/i18n/en.settings'
import { zhSettings } from '~/i18n/zh-CN.settings'
import { proxyOptions } from '~/pages/settings/fields/connection'
import { ALL_FIELDS, COMPANIONS, GROUP_IDS, SECTIONS, fieldById } from '~/pages/settings/groups'
import { condKeys } from '~/pages/settings/model'
import { labelKey, sectionKeys } from '~/pages/settings/strings'

const zh = zhSettings as Record<string, string>
const en = enSettings as Record<string, string>
const has = (key: string) => Object.prototype.hasOwnProperty.call(zh, `settings.${key}`)

describe('settings field tables', () => {
  it('have a string for every label, help, unit, option and note in both languages', () => {
    const keys = new Set<string>(GROUP_IDS.map((g) => `g.${g}`))
    for (const g of GROUP_IDS) for (const s of SECTIONS[g]) for (const k of sectionKeys(s)) keys.add(k)
    for (const o of [...proxyOptions('None'), ...proxyOptions(-1)]) keys.add(o.label)
    const missing = [...keys].filter((k) => !has(k))
    expect(missing).toEqual([])
    for (const k of keys) {
      expect(zh[`settings.${k}`]?.trim(), k).toBeTruthy()
      expect(en[`settings.${k}`]?.trim(), k).toBeTruthy()
    }
  })

  it('have every string the page code names by a literal key', () => {
    const dir = join(process.cwd(), 'src/pages/settings')
    const files = readdirSync(dir).filter((f) => /\.tsx?$/.test(f))
    const keys = new Set<string>()
    for (const f of files)
      for (const m of readFileSync(join(dir, f), 'utf8').matchAll(/\bst\(\s*'([^']+)'/g)) if (!m[1]!.startsWith('common.')) keys.add(m[1]!)
    // st(cond ? 'a' : 'b'): both branches.
    for (const f of files)
      for (const m of readFileSync(join(dir, f), 'utf8').matchAll(/\bst\([^()]*\?\s*'([^']+)'\s*:\s*'([^']+)'/g)) {
        keys.add(m[1]!)
        keys.add(m[2]!)
      }
    expect(keys.size).toBeGreaterThan(20)
    expect([...keys].filter((k) => !has(k) || !Object.prototype.hasOwnProperty.call(en, `settings.${k}`))).toEqual([])
  })

  it('take the words every part shares from common.*', () => {
    expect(fieldById('torrent_stop_condition')?.options).toContainEqual({ value: 'None', label: 'common.none' })
    expect(Object.keys(zh).filter((k) => k.startsWith('settings.common.'))).toEqual([])
  })

  it('say 跟踪器, never Tracker, in Chinese', () => {
    expect(Object.entries(zh).filter(([, v]) => /tracker/i.test(v))).toEqual([])
  })

  it('keep identical key sets in zh-CN and en', () => {
    expect(Object.keys(en).sort()).toEqual(Object.keys(zh).sort())
    for (const k of Object.keys(zh)) expect(k.startsWith('settings.'), k).toBe(true)
  })

  it('use each field label key of the dictionary', () => {
    const used = new Set(ALL_FIELDS.map((f) => `settings.${labelKey(f)}`))
    const unused = Object.keys(zh).filter((k) => k.startsWith('settings.f.') && !used.has(k))
    expect(unused).toEqual([])
  })

  it('name each field once and point only at fields that exist', () => {
    const ids = ALL_FIELDS.map((f) => f.id)
    expect(new Set(ids).size).toBe(ids.length)
    for (const f of ALL_FIELDS) {
      for (const k of condKeys(f.dependsOn)) expect(fieldById(k), `${f.id} depends on ${k}`).toBeDefined()
      if (f.companion) expect(fieldById(f.companion)?.kind, f.id).toBe('select')
      if (f.kind === 'time') expect(f.keys?.length, f.id).toBe(2)
      if (f.kind === 'select') expect(!!f.options || !!f.source, f.id).toBe(true)
      if (f.enableKey) expect(f.kind, f.id).toBe('limit')
    }
    expect(COMPANIONS.has('file_log_age_type')).toBe(true)
  })

  it('cover what qBittorrent 5.3\'s options page added', () => {
    const sample: Partial<Record<(typeof GROUP_IDS)[number], string[]>> = {
      behavior: ['confirm_torrent_deletion', 'store_search_jobs', 'store_search_job_results'],
      downloads: ['torrent_files_backup_enabled', 'torrent_files_backup_dir', 'torrent_files_finished_backup_dir_enabled', 'torrent_files_finished_backup_dir', 'remove_torrent_file_backup', 'mail_notification_encryption_type'],
      connection: ['i2p_pex_enabled'],
      bittorrent: ['share_limits_mode'],
      webui: ['web_ui_sessions_count_limit'],
      advanced: ['confirm_remove_all_tags', 'confirm_remove_tracker_from_all_torrents', 'python_executable_path', 'start_paused', 'shutdown_timeout', 'seeding_outgoing_connections', 'enable_multi_connections_from_same_peer_id', 'max_outstanding_block_requests', 'webtorrent_stun_server', 'i2p_inbound_length_variance', 'i2p_outbound_length_variance'],
    }
    for (const g of GROUP_IDS) {
      const ids = new Set(SECTIONS[g].flatMap((s) => s.fields.map((f) => f.id)))
      for (const id of sample[g] ?? []) expect(ids.has(id), `${g}: ${id}`).toBe(true)
    }
    expect(SECTIONS.webui.some((s) => s.extra === 'api-key')).toBe(true)
  })

  it('cover the pages of qBittorrent 5.0\'s options dialog', () => {
    const sample: Record<(typeof GROUP_IDS)[number], string[]> = {
      behavior: ['file_log_enabled', 'file_log_age_type', 'performance_warning'],
      downloads: ['torrent_content_layout', 'add_stopped_enabled', 'torrent_stop_condition', 'auto_delete_mode', 'save_path', 'export_dir', 'excluded_file_names', 'mail_notification_smtp', 'autorun_program'],
      connection: ['bittorrent_protocol', 'listen_port', 'upnp', 'max_connec', 'proxy_type', 'proxy_rss', 'ip_filter_path', 'banned_IPs'],
      speed: ['dl_limit', 'alt_up_limit', 'schedule_from', 'scheduler_days', 'limit_lan_peers'],
      bittorrent: ['dht', 'encryption', 'max_active_checking_torrents', 'max_active_torrents', 'slow_torrent_inactive_timer', 'max_ratio', 'max_ratio_act', 'add_trackers'],
      rss: ['rss_refresh_interval', 'rss_max_articles_per_feed', 'rss_smart_episode_filters'],
      webui: ['web_ui_port', 'web_ui_password', 'bypass_auth_subnet_whitelist', 'web_ui_ban_duration', 'alternative_webui_path', 'web_ui_domain_list', 'web_ui_custom_http_headers', 'web_ui_reverse_proxies_list', 'dyndns_domain'],
      advanced: ['memory_working_set_limit', 'current_network_interface', 'current_interface_address', 'save_resume_data_interval', 'enable_embedded_tracker', 'async_io_threads', 'disk_io_type', 'send_buffer_watermark', 'outgoing_ports_max', 'upnp_lease_duration', 'peer_tos', 'utp_tcp_mixed_mode', 'ssrf_mitigation', 'upload_choking_algorithm', 'announce_ip', 'stop_tracker_timeout', 'peer_turnover_interval'],
    }
    for (const g of GROUP_IDS) {
      const ids = new Set(SECTIONS[g].flatMap((s) => s.fields.map((f) => f.id)))
      for (const id of sample[g]) expect(ids.has(id), `${g}: ${id}`).toBe(true)
    }
  })
})
