import { describe, expect, it } from 'vitest'
import type { Preferences } from '~/api/types'
import { isDirect, movedWebUiUrl } from '~/pages/settings/address'
import { proxyOptions } from '~/pages/settings/fields/connection'
import { ALL_CHECKS, ALL_FIELDS, fieldById, groupOf, groupsOf, SECTIONS } from '~/pages/settings/groups'
import { maskApiKey } from '~/pages/settings/apikey'
import {
  assess,
  buildAllows,
  extraPresent,
  fieldError,
  formatNumber,
  initialDraft,
  isChanged,
  isEnabled,
  isPresent,
  isWriteOnly,
  parseNumber,
  parseTime,
  randomPort,
  scanDirRows,
  toApi,
  toEdit,
  type Draft,
  type Edit,
  type FieldDef,
} from '~/pages/settings/model'

const def = (id: string): FieldDef => {
  const d = fieldById(id)
  if (!d) throw new Error(`no field ${id}`)
  return d
}

/** A realistic slice of qBittorrent 5.0's app/preferences. */
const PREFS: Preferences = {
  save_path: '/downloads',
  temp_path_enabled: false,
  temp_path: '/downloads/incomplete',
  export_dir: '',
  export_dir_fin: '/torrents/done',
  dl_limit: 1024000,
  up_limit: 0,
  alt_dl_limit: 1000,
  alt_up_limit: 10240,
  max_connec: -1,
  max_connec_per_torrent: 100,
  max_ratio_enabled: false,
  max_ratio: -1,
  max_seeding_time_enabled: true,
  max_seeding_time: 1440,
  max_inactive_seeding_time_enabled: false,
  max_inactive_seeding_time: -1,
  max_ratio_act: 0,
  scheduler_enabled: true,
  schedule_from_hour: 8,
  schedule_from_min: 0,
  schedule_to_hour: 20,
  schedule_to_min: 5,
  scheduler_days: 0,
  auto_tmm_enabled: false,
  torrent_content_layout: 'Original',
  proxy_type: 'None',
  proxy_ip: '',
  proxy_port: 8080,
  proxy_auth_enabled: false,
  proxy_username: '',
  proxy_password: '',
  web_ui_username: 'admin',
  web_ui_port: 8080,
  use_https: false,
  listen_port: 6881,
  outgoing_ports_min: 0,
  outgoing_ports_max: 0,
  add_stopped_enabled: false,
  start_paused_enabled: false,
  scan_dirs: { '/watch/b': 1, '/watch/a': 0, '/watch/c': '/srv/c' },
  alternative_webui_enabled: false,
  alternative_webui_path: '',
}

const edits = (d: Draft, patch: Record<string, Partial<Edit>>): Draft => {
  const out: Draft = { ...d }
  for (const [k, v] of Object.entries(patch)) out[k] = { ...(out[k] ?? { on: false, text: '' }), ...v }
  return out
}

describe('numbers and units', () => {
  it('shows byte rates in KiB/s and sends them back in bytes', () => {
    const d = def('dl_limit')
    expect(toEdit(d, PREFS)).toEqual({ on: false, text: '1000' })
    expect(toApi(d, { on: false, text: '1500' }, PREFS.dl_limit)).toEqual({ dl_limit: 1536000 })
    expect(toApi(d, { on: false, text: '0.5' }, PREFS.dl_limit)).toEqual({ dl_limit: 512 })
  })

  it('leaves a rate that is not whole KiB alone until it is edited', () => {
    const d = def('alt_dl_limit')
    const e = toEdit(d, PREFS)
    expect(e.text).toBe('0.98')
    expect(isChanged(d, e, e, PREFS.alt_dl_limit)).toBe(false)
    expect(isChanged(d, e, { ...e, text: '1' }, PREFS.alt_dl_limit)).toBe(true)
  })

  it('treats a retyped equal number as unchanged', () => {
    const d = def('listen_port')
    const e = toEdit(d, PREFS)
    expect(isChanged(d, e, { on: false, text: ' 6881' }, PREFS.listen_port)).toBe(false)
    expect(isChanged(d, e, { on: false, text: '68' }, PREFS.listen_port)).toBe(true)
    expect(isChanged(d, e, { on: false, text: '68a' }, PREFS.listen_port)).toBe(true)
  })

  it('converts each unit the way qBittorrent stores it', () => {
    // Bytes in the API, MiB / KiB in the form.
    expect(toEdit(def('torrent_file_size_limit'), { torrent_file_size_limit: 104_857_600 }).text).toBe('100')
    expect(toApi(def('torrent_file_size_limit'), { on: false, text: '150' }, 0)).toEqual({ torrent_file_size_limit: 157_286_400 })
    expect(toEdit(def('disk_queue_size'), { disk_queue_size: 1_048_576 }).text).toBe('1024')
    expect(toApi(def('socket_send_buffer_size'), { on: false, text: '64' }, 0)).toEqual({ socket_send_buffer_size: 65536 })
    // Already KiB, KiB/s, MiB, minutes or seconds in the API: sent as typed.
    expect(toApi(def('slow_torrent_dl_rate_threshold'), { on: false, text: '2' }, 2)).toEqual({ slow_torrent_dl_rate_threshold: 2 })
    expect(toApi(def('file_log_max_size'), { on: false, text: '65' }, 65)).toEqual({ file_log_max_size: 65 })
    expect(toApi(def('send_buffer_watermark'), { on: false, text: '500' }, 500)).toEqual({ send_buffer_watermark: 500 })
    expect(toApi(def('memory_working_set_limit'), { on: false, text: '512' }, 512)).toEqual({ memory_working_set_limit: 512 })
    expect(toApi(def('max_seeding_time'), { on: true, text: '60' }, -1)).toEqual({ max_seeding_time_enabled: true, max_seeding_time: 60 })
    // Enums go back as the numbers (or names) the server sent.
    expect(toApi(def('encryption'), { on: false, text: '1' }, 0)).toEqual({ encryption: 1 })
    expect(toApi(def('max_ratio_act'), { on: false, text: '3' }, 0)).toEqual({ max_ratio_act: 3 })
    expect(toApi(def('upload_choking_algorithm'), { on: false, text: '2' }, 1)).toEqual({ upload_choking_algorithm: 2 })
    expect(toApi(def('torrent_stop_condition'), { on: false, text: 'FilesChecked' }, 'None')).toEqual({ torrent_stop_condition: 'FilesChecked' })
    expect(toApi(def('proxy_type'), { on: false, text: '2' }, -1)).toEqual({ proxy_type: 2 })
  })

  it('shows a disabled limit with the default qBittorrent offers when it is turned on', () => {
    expect(toEdit(def('max_seeding_time'), { max_seeding_time_enabled: false, max_seeding_time: -1 })).toEqual({ on: false, text: '1440' })
    expect(toEdit(def('max_ratio'), { max_ratio_enabled: true, max_ratio: 0 })).toEqual({ on: true, text: '0' })
    expect(toEdit(def('max_uploads'), { max_uploads: 0 })).toEqual({ on: false, text: '20' })
  })

  it('parses whole numbers, and decimals only where allowed', () => {
    expect(parseNumber(def('listen_port'), '12')).toBe(12)
    expect(parseNumber(def('listen_port'), '1.5')).toBeNull()
    expect(parseNumber(def('max_ratio'), '1.5')).toBe(1.5)
    expect(parseNumber(def('dl_limit'), '2.5')).toBe(2.5)
    expect(parseNumber(def('listen_port'), '')).toBeNull()
    expect(parseNumber(def('max_active_downloads'), '-1')).toBe(-1)
    expect(formatNumber(1.234)).toBe('1.23')
    expect(formatNumber(7)).toBe('7')
  })

  it('validates format and bounds', () => {
    const port = def('web_ui_port')
    expect(fieldError(port, { on: false, text: '' })).toEqual({ key: 'err.required' })
    expect(fieldError(port, { on: false, text: 'x' })).toEqual({ key: 'err.int' })
    expect(fieldError(port, { on: false, text: '70000' })).toEqual({ key: 'err.range', params: { min: 1, max: 65535 } })
    expect(fieldError(port, { on: false, text: '8080' })).toBeNull()
    expect(fieldError(def('max_active_downloads'), { on: false, text: '-2' })).toEqual({ key: 'err.min', params: { min: -1 } })
    expect(fieldError(def('max_ratio'), { on: true, text: 'abc' })).toEqual({ key: 'err.number' })
    // Blanks do not fill a required host; a password may hold anything.
    expect(fieldError(def('proxy_ip'), { on: false, text: '  ' })).toEqual({ key: 'err.required' })
    expect(fieldError(def('web_ui_username'), { on: false, text: ' ab' })).toBeNull()
    expect(fieldError(def('web_ui_password'), { on: false, text: '      ' }, true)).toBeNull()
  })
})

describe('limits', () => {
  it('maps a switch + number onto -1 for "no limit"', () => {
    const d = def('max_connec')
    const e = toEdit(d, PREFS)
    expect(e).toEqual({ on: false, text: '500' })
    expect(toApi(d, { on: true, text: '500' }, -1)).toEqual({ max_connec: 500 })
    expect(toApi(d, e, -1)).toEqual({ max_connec: -1 })
    expect(toEdit(def('max_connec_per_torrent'), PREFS)).toEqual({ on: true, text: '100' })
    // While off, a bad number does not matter.
    expect(fieldError(d, { on: false, text: 'zz' })).toBeNull()
  })

  it('sends a limit with its own flag together, and the flag alone when off', () => {
    const d = def('max_ratio')
    const e = toEdit(d, PREFS)
    expect(e).toEqual({ on: false, text: '1' })
    expect(toApi(d, { on: true, text: '1.5' }, -1)).toEqual({ max_ratio_enabled: true, max_ratio: 1.5 })
    expect(toApi(d, e, -1)).toEqual({ max_ratio_enabled: false })
    expect(isChanged(d, e, { on: false, text: '3' }, -1)).toBe(false)
    expect(toEdit(def('max_seeding_time'), PREFS)).toEqual({ on: true, text: '1440' })
  })
})

describe('other kinds', () => {
  it('optional paths: off sends an empty path, on needs one', () => {
    const d = def('export_dir')
    expect(toEdit(d, PREFS)).toEqual({ on: false, text: '' })
    expect(toEdit(def('export_dir_fin'), PREFS)).toEqual({ on: true, text: '/torrents/done' })
    expect(fieldError(d, { on: true, text: ' ' })).toEqual({ key: 'err.required' })
    expect(toApi(d, { on: true, text: ' /x ' }, '')).toEqual({ export_dir: '/x' })
    expect(toApi(def('export_dir_fin'), { on: false, text: '/torrents/done' }, '')).toEqual({ export_dir_fin: '' })
  })

  it('times write hour and minute together', () => {
    const d = def('schedule_to')
    expect(toEdit(d, PREFS)).toEqual({ on: false, text: '20:05' })
    expect(toApi(d, { on: false, text: '07:30' }, undefined)).toEqual({ schedule_to_hour: 7, schedule_to_min: 30 })
    expect(parseTime('24:00')).toBeNull()
    expect(fieldError(d, { on: false, text: '' })).toEqual({ key: 'err.time' })
  })

  it('selects answer in the type the server used', () => {
    expect(toApi(def('scheduler_days'), { on: false, text: '3' }, 0)).toEqual({ scheduler_days: 3 })
    expect(toApi(def('auto_tmm_enabled'), { on: false, text: 'true' }, false)).toEqual({ auto_tmm_enabled: true })
    expect(toApi(def('proxy_type'), { on: false, text: 'SOCKS5' }, 'None')).toEqual({ proxy_type: 'SOCKS5' })
    expect(toEdit(def('auto_tmm_enabled'), PREFS)).toEqual({ on: false, text: 'false' })
  })

  it('a write-only password starts empty and is sent only when typed', () => {
    const d = def('web_ui_password')
    expect(isPresent(d, PREFS)).toBe(true)
    expect(isWriteOnly(d, PREFS)).toBe(true)
    expect(toEdit(d, PREFS).text).toBe('')
    expect(toApi(d, { on: false, text: '' }, undefined, true)).toEqual({})
    expect(toApi(d, { on: false, text: 'secret1' }, undefined, true)).toEqual({ web_ui_password: 'secret1' })
    expect(fieldError(d, { on: false, text: 'abc' }, true)).toEqual({ key: 'err.minlen', params: { n: 6 } })
    expect(fieldError(d, { on: false, text: '' }, true)).toBeNull()
    // The proxy password comes back from the server: an ordinary secret.
    expect(isWriteOnly(def('proxy_password'), PREFS)).toBe(false)
    expect(isWriteOnly(def('proxy_password'), { proxy_auth_enabled: true })).toBe(true)
  })
})

describe('presence and conditions', () => {
  it('shows only what the server has', () => {
    expect(isPresent(def('save_path'), PREFS)).toBe(true)
    expect(isPresent(def('use_unwanted_folder'), PREFS)).toBe(false)
    expect(isPresent(def('schedule_from'), PREFS)).toBe(true)
    expect(isPresent(def('schedule_from'), { schedule_from_hour: 1 })).toBe(false)
    // The 4.x name is hidden when the 5.0 one exists.
    expect(isPresent(def('start_paused_enabled'), PREFS)).toBe(false)
    expect(isPresent(def('start_paused_enabled'), { start_paused_enabled: true })).toBe(true)
    expect(isPresent(def('web_ui_password'), {})).toBe(false)
    // The Python path is "python_executable_path" (5.0+); SSL torrents and the URL tracker list come with 5.0 and 5.1.
    expect(isPresent(def('python_executable_path'), { python_executable_path: '' })).toBe(true)
    expect(isPresent(def('ssl_listen_port'), { ssl_enabled: false, ssl_listen_port: 41503 })).toBe(true)
    expect(isPresent(def('add_trackers_url'), PREFS)).toBe(false)
    expect(Object.keys(initialDraft(ALL_FIELDS, PREFS))).not.toContain('use_unwanted_folder')
  })

  it('enables fields by their switches and selects', () => {
    const d = initialDraft(ALL_FIELDS, PREFS)
    const get = (id: string) => d[id]
    const defOf = (id: string) => (d[id] ? fieldById(id) : undefined)
    expect(isEnabled(def('temp_path'), get, defOf)).toBe(false)
    expect(isEnabled(def('schedule_from'), get, defOf)).toBe(true)
    expect(isEnabled(def('proxy_ip'), get, defOf)).toBe(false)
    expect(isEnabled(def('max_ratio_act'), get, defOf)).toBe(true) // seeding time is on
    // A parent the server lacks (dont_count_slow_torrents) does not hold its children back.
    expect(isEnabled(def('slow_torrent_dl_rate_threshold'), get, defOf)).toBe(true)

    const socks4 = edits(d, { proxy_type: { text: 'SOCKS4' }, proxy_auth_enabled: { on: true } })
    const get4 = (id: string) => socks4[id]
    expect(isEnabled(def('proxy_ip'), get4, defOf)).toBe(true)
    expect(isEnabled(def('proxy_username'), get4, defOf)).toBe(false)
    // Only BitTorrent goes through a SOCKS4 proxy.
    expect(isEnabled(def('proxy_bittorrent'), get4, defOf)).toBe(true)
    expect(isEnabled(def('proxy_rss'), get4, defOf)).toBe(false)
    expect(isEnabled(def('proxy_misc'), get4, defOf)).toBe(false)
    const socks5 = edits(socks4, { proxy_type: { text: 'SOCKS5' } })
    expect(isEnabled(def('proxy_username'), (id) => socks5[id], defOf)).toBe(true)
  })
})

describe('assess', () => {
  const initial = initialDraft(ALL_FIELDS, PREFS)

  it('finds nothing to save in an untouched form', () => {
    const a = assess(ALL_FIELDS, ALL_CHECKS, PREFS, initial, initial)
    expect(a.changed.size).toBe(0)
    expect(a.errors.size).toBe(0)
    expect(a.payload).toEqual({})
  })

  it('sends only the changed keys, in API units', () => {
    const d = edits(initial, { save_path: { text: '/data ' }, up_limit: { text: '100' }, max_ratio: { on: true, text: '2' } })
    const a = assess(ALL_FIELDS, ALL_CHECKS, PREFS, initial, d)
    expect([...a.changed].sort()).toEqual(['max_ratio', 'save_path', 'up_limit'])
    expect(a.payload).toEqual({ save_path: '/data', up_limit: 102400, max_ratio_enabled: true, max_ratio: 2 })
    expect(groupsOf(a.changed)).toEqual(new Set(['downloads', 'speed', 'bittorrent']))
  })

  it('blocks on invalid changed fields and on required ones turned on empty', () => {
    const d = edits(initial, { listen_port: { text: '99999' }, alternative_webui_enabled: { on: true } })
    const a = assess(ALL_FIELDS, ALL_CHECKS, PREFS, initial, d)
    expect(a.errors.get('listen_port')?.key).toBe('err.range')
    expect(a.errors.get('alternative_webui_path')?.key).toBe('err.required')
    expect(a.payload.alternative_webui_enabled).toBe(true)
  })

  it('flags an optional path switched on without a path, though it changes nothing yet', () => {
    const d = edits(initial, { export_dir: { on: true } })
    const a = assess(ALL_FIELDS, ALL_CHECKS, PREFS, initial, d)
    expect(a.changed.has('export_dir')).toBe(false)
    expect(a.errors.get('export_dir')?.key).toBe('err.required')
  })

  it('counts a value edited and put back by hand as unchanged', () => {
    const d = edits(initial, {
      up_limit: { text: '0.0' },
      listen_port: { text: '06881' },
      max_ratio: { text: '5' }, // off: the number does not matter
      schedule_to: { text: '20:05' },
      export_dir_fin: { on: true, text: '/torrents/done ' },
      web_ui_password: { text: '' },
    })
    const a = assess(ALL_FIELDS, ALL_CHECKS, PREFS, initial, d)
    expect(a.changed.size).toBe(0)
    expect(a.payload).toEqual({})
  })

  it('ignores a bad value under a switch that is off', () => {
    const d = edits(initial, { temp_path: { text: '' } })
    const a = assess(ALL_FIELDS, ALL_CHECKS, PREFS, initial, d)
    expect(a.errors.size).toBe(0)
    expect(a.payload).toEqual({ temp_path: '' })
  })

  it('checks rules over several fields when one of them changed', () => {
    const same = edits(initial, { schedule_to: { text: '08:00' } })
    expect(assess(ALL_FIELDS, ALL_CHECKS, PREFS, initial, same).errors.get('schedule_to')?.key).toBe('err.same_time')
    const ports = edits(initial, { outgoing_ports_min: { text: '5000' }, outgoing_ports_max: { text: '4000' } })
    expect(assess(ALL_FIELDS, ALL_CHECKS, PREFS, initial, ports).errors.get('outgoing_ports_max')?.key).toBe('err.ports_order')
    const zero = edits(initial, { outgoing_ports_min: { text: '5000' } })
    expect(assess(ALL_FIELDS, ALL_CHECKS, PREFS, initial, zero).errors.size).toBe(0)
  })
})

describe('helpers', () => {
  it('routes groups', () => {
    expect(groupOf('')).toBeNull()
    expect(groupOf('nope')).toBeNull()
    expect(groupOf('speed')).toBe('speed')
    expect(groupOf('webui/extra')).toBe('webui')
  })

  it('lists watched folders', () => {
    expect(scanDirRows(PREFS.scan_dirs)).toEqual([
      { path: '/watch/a', target: 'monitored' },
      { path: '/watch/b', target: 'default' },
      { path: '/watch/c', target: '/srv/c' },
    ])
    expect(scanDirRows(null)).toEqual([])
    expect(scanDirRows([1])).toEqual([])
  })

  it('picks random ports in the unprivileged range', () => {
    expect(randomPort(() => 0)).toBe(1024)
    expect(randomPort(() => 0.999999)).toBe(65535)
  })

  it('knows where the WebUI moves to', () => {
    const loc = { protocol: 'http:', hostname: 'nas.lan', port: '8080', pathname: '/' }
    expect(movedWebUiUrl({ save_path: '/x' }, PREFS, loc)).toBeNull()
    expect(movedWebUiUrl({ web_ui_port: 9090 }, PREFS, loc)).toBe('http://nas.lan:9090/')
    expect(movedWebUiUrl({ use_https: true }, PREFS, loc)).toBe('https://nas.lan:8080/')
    expect(isDirect(loc, PREFS)).toBe(true)
    expect(isDirect({ ...loc, protocol: 'https:', port: '' }, PREFS)).toBe(false)
  })

  it('offers proxy types by the API generation', () => {
    expect(proxyOptions('None').map((o) => o.value)).toEqual(['None', 'SOCKS4', 'SOCKS5', 'HTTP'])
    expect(proxyOptions(-1).map((o) => o.value)).toContain('4')
  })

  it('says 停止 for the seeding-limit action on every server version', () => {
    expect(def('max_ratio_act').options).toContainEqual({ value: '0', label: 'o.share.stop' })
  })
})

/** A slice of qBittorrent 5.3's app/preferences (Web API 2.16.2), as appcontroller.cpp at release-5.3.0 writes it. */
const PREFS_53: Preferences = {
  save_path: '/downloads',
  // export_dir / export_dir_fin are gone (2.16.0): backups replace them.
  torrent_files_backup_enabled: false,
  torrent_files_backup_dir: 'backup',
  torrent_files_finished_backup_dir_enabled: true,
  torrent_files_finished_backup_dir: '/torrents/done',
  remove_torrent_file_backup: false,
  // use_subcategories is gone (2.15.0); mail_notification_ssl_enabled became an encryption type (2.16.0).
  mail_notification_enabled: true,
  mail_notification_smtp: 'smtp.example.com',
  mail_notification_encryption_type: 'SMTPS',
  max_ratio_enabled: false,
  max_ratio: -1,
  max_seeding_time_enabled: false,
  max_seeding_time: -1,
  max_inactive_seeding_time_enabled: true,
  max_inactive_seeding_time: 60,
  share_limits_mode: 'MatchAny',
  max_ratio_act: 0,
  web_ui_username: 'admin',
  web_ui_session_timeout: 3600,
  web_ui_sessions_count_limit: 0,
  web_ui_api_key: '',
  confirm_torrent_deletion: true,
  confirm_remove_all_tags: true,
  confirm_remove_tracker_from_all_torrents: true,
  store_search_jobs: false,
  store_search_job_results: false,
  python_executable_path: '',
  start_paused: false,
  shutdown_timeout: -1,
  seeding_outgoing_connections: true,
  enable_multi_connections_from_same_peer_id: false,
  max_outstanding_block_requests: 2000,
  webtorrent_stun_server: 'stun.l.google.com:19302',
  i2p_enabled: false,
  i2p_pex_enabled: false,
  i2p_inbound_length_variance: 0,
  i2p_outbound_length_variance: 0,
}

describe('seeding limits on every server version', () => {
  const limits = ['max_ratio', 'max_seeding_time', 'max_inactive_seeding_time'] as const
  const flag = (id: string) => `${id}_enabled`

  it('sends the value with the flag when a limit is turned on without touching the number', () => {
    // 5.2+ sets the limit from the value key (the flag is read only when false); up to 5.1 the flag reads the value
    // key beside it and takes 0 when it is missing. Both keys together work on both.
    for (const prefs of [PREFS, PREFS_53]) {
      const initial = initialDraft(ALL_FIELDS, prefs)
      for (const id of limits) {
        if (initial[id]?.on) continue
        const a = assess(ALL_FIELDS, ALL_CHECKS, prefs, initial, edits(initial, { [id]: { on: true } }))
        const shown = Number(initial[id]?.text)
        expect(a.payload, id).toEqual({ [flag(id)]: true, [id]: shown })
        // The number shown while off is qBittorrent's own default, never the -1 the server sent.
        expect(shown, id).toBeGreaterThanOrEqual(0)
      }
    }
  })

  it('sends the flag with a value changed while the limit is on', () => {
    const initial = initialDraft(ALL_FIELDS, PREFS_53)
    const a = assess(ALL_FIELDS, ALL_CHECKS, PREFS_53, initial, edits(initial, { max_inactive_seeding_time: { text: '90' } }))
    expect(a.payload).toEqual({ max_inactive_seeding_time_enabled: true, max_inactive_seeding_time: 90 })
    const ratio = initialDraft(ALL_FIELDS, { max_ratio_enabled: true, max_ratio: 2 })
    const b = assess(ALL_FIELDS, ALL_CHECKS, { max_ratio_enabled: true, max_ratio: 2 }, ratio, edits(ratio, { max_ratio: { text: '1.5' } }))
    expect(b.payload).toEqual({ max_ratio_enabled: true, max_ratio: 1.5 })
  })

  it('sends only the false flag when a limit is turned off', () => {
    const initial = initialDraft(ALL_FIELDS, PREFS_53)
    const a = assess(ALL_FIELDS, ALL_CHECKS, PREFS_53, initial, edits(initial, { max_inactive_seeding_time: { on: false } }))
    expect(a.payload).toEqual({ max_inactive_seeding_time_enabled: false })
  })

  it('chooses how the limits combine on 5.3 only, and the action by number everywhere', () => {
    expect(isPresent(def('share_limits_mode'), PREFS_53)).toBe(true)
    expect(isPresent(def('share_limits_mode'), PREFS)).toBe(false)
    expect(def('share_limits_mode').options).toEqual([
      { value: 'MatchAny', label: 'o.share_mode.MatchAny' },
      { value: 'MatchAll', label: 'o.share_mode.MatchAll' },
    ])
    expect(toApi(def('share_limits_mode'), { on: false, text: 'MatchAll' }, 'MatchAny')).toEqual({ share_limits_mode: 'MatchAll' })
    // ShareLimitAction: Stop 0, Remove 1, EnableSuperSeeding 2, RemoveWithContent 3 (sharelimits.h), in the official order.
    const opts = def('max_ratio_act').options
    expect(Array.isArray(opts) && opts.map((o) => o.value)).toEqual(['0', '1', '3', '2'])
    expect(toApi(def('max_ratio_act'), { on: false, text: '2' }, 0)).toEqual({ max_ratio_act: 2 })
    // Both wait for a limit to be on.
    const d = initialDraft(ALL_FIELDS, { ...PREFS_53, max_inactive_seeding_time_enabled: false })
    const defOf = (id: string) => (d[id] ? fieldById(id) : undefined)
    expect(isEnabled(def('share_limits_mode'), (id) => d[id], defOf)).toBe(false)
    expect(isEnabled(def('max_ratio_act'), (id) => d[id], defOf)).toBe(false)
  })
})

describe('qBittorrent 5.3 preferences', () => {
  const shown = (prefs: Preferences) => new Set(ALL_FIELDS.filter((f) => isPresent(f, prefs)).map((f) => f.id))

  it('shows the new settings and hides the ones that are gone', () => {
    const on53 = shown(PREFS_53)
    for (const id of [
      'torrent_files_backup_enabled',
      'torrent_files_backup_dir',
      'torrent_files_finished_backup_dir_enabled',
      'torrent_files_finished_backup_dir',
      'remove_torrent_file_backup',
      'mail_notification_encryption_type',
      'share_limits_mode',
      'web_ui_sessions_count_limit',
      'confirm_torrent_deletion',
      'confirm_remove_all_tags',
      'confirm_remove_tracker_from_all_torrents',
      'store_search_jobs',
      'store_search_job_results',
      'python_executable_path',
      'start_paused',
      'shutdown_timeout',
      'seeding_outgoing_connections',
      'enable_multi_connections_from_same_peer_id',
      'max_outstanding_block_requests',
      'webtorrent_stun_server',
      'i2p_pex_enabled',
      'i2p_inbound_length_variance',
      'i2p_outbound_length_variance',
    ])
      expect(on53.has(id), id).toBe(true)
    for (const id of ['export_dir', 'export_dir_fin', 'use_subcategories', 'mail_notification_ssl_enabled']) expect(on53.has(id), id).toBe(false)
    // And the other way round on 5.0.
    const on50 = shown(PREFS)
    expect(on50.has('export_dir')).toBe(true)
    expect(on50.has('torrent_files_backup_enabled')).toBe(false)
    expect(on50.has('mail_notification_encryption_type')).toBe(false)
  })

  it('reads and writes the new kinds of value', () => {
    // SMTPEncryptionType by name.
    expect(toEdit(def('mail_notification_encryption_type'), PREFS_53)).toEqual({ on: false, text: 'SMTPS' })
    expect(toApi(def('mail_notification_encryption_type'), { on: false, text: 'STARTTLS' }, 'SMTPS')).toEqual({
      mail_notification_encryption_type: 'STARTTLS',
    })
    // Backup folders: a switch and a path each, the path only while its switch is on; relative paths are fine.
    const d = initialDraft(ALL_FIELDS, PREFS_53)
    const defOf = (id: string) => (d[id] ? fieldById(id) : undefined)
    expect(isEnabled(def('torrent_files_backup_dir'), (id) => d[id], defOf)).toBe(false)
    expect(isEnabled(def('torrent_files_finished_backup_dir'), (id) => d[id], defOf)).toBe(true)
    const a = assess(ALL_FIELDS, ALL_CHECKS, PREFS_53, d, edits(d, { torrent_files_backup_enabled: { on: true }, torrent_files_backup_dir: { text: 'mine' } }))
    expect(a.errors.size).toBe(0)
    expect(a.payload).toEqual({ torrent_files_backup_enabled: true, torrent_files_backup_dir: 'mine' })
    // -1 is a valid shutdown timeout; 0 sessions means unlimited; I2P length variance goes below zero.
    expect(fieldError(def('shutdown_timeout'), { on: false, text: '-1' })).toBeNull()
    expect(fieldError(def('shutdown_timeout'), { on: false, text: '-2' })).toEqual({ key: 'err.min', params: { min: -1 } })
    expect(fieldError(def('web_ui_sessions_count_limit'), { on: false, text: '0' })).toBeNull()
    expect(fieldError(def('i2p_inbound_length_variance'), { on: false, text: '-3' })).toBeNull()
    expect(fieldError(def('i2p_inbound_length_variance'), { on: false, text: '8' })).toEqual({ key: 'err.range', params: { min: -7, max: 7 } })
  })

  it('shows the API key card only where the server has a key setting', () => {
    const card = Object.values(SECTIONS)
      .flat()
      .find((s) => s.extra === 'api-key')
    expect(card).toBeDefined()
    expect(extraPresent(card!, PREFS_53)).toBe(true)
    expect(extraPresent(card!, PREFS)).toBe(false)
    expect(maskApiKey('qbt_abcdefghijklmnopqrstuvwxyz012345')).toBe(`qbt_${'•'.repeat(26)}012345`)
    expect(maskApiKey('short')).toBe('•••••')
  })
})

describe('build gating', () => {
  it('hides what the server’s libtorrent or platform has no use for, as qBittorrent’s own options page does', () => {
    const lt2011 = { libtorrent: '2.0.11.0', platform: 'linux' }
    const lt21 = { libtorrent: '2.1.0.0', platform: 'windows' }
    const lt12 = { libtorrent: '1.2.20.0', platform: 'windows' }
    expect(buildAllows(def('webtorrent_stun_server'), lt2011)).toBe(false)
    expect(buildAllows(def('webtorrent_stun_server'), lt21)).toBe(true)
    expect(buildAllows(def('i2p_pex_enabled'), lt2011)).toBe(false)
    expect(buildAllows(def('enable_multi_connections_from_same_peer_id'), lt2011)).toBe(false)
    expect(buildAllows(def('enable_multi_connections_from_same_peer_id'), { libtorrent: '2.0.13.0' })).toBe(true)
    expect(buildAllows(def('i2p_inbound_length_variance'), { libtorrent: '2.0.12.0' })).toBe(true)
    expect(buildAllows(def('i2p_enabled'), lt12)).toBe(false)
    expect(buildAllows(def('i2p_enabled'), lt2011)).toBe(true)
    expect(buildAllows(def('disk_cache'), lt12)).toBe(true)
    expect(buildAllows(def('disk_cache'), lt2011)).toBe(false)
    expect(buildAllows(def('memory_working_set_limit'), lt2011)).toBe(false) // Linux
    expect(buildAllows(def('memory_working_set_limit'), lt21)).toBe(true)
    expect(buildAllows(def('mark_of_the_web'), lt2011)).toBe(false)
    expect(buildAllows(def('mark_of_the_web'), lt21)).toBe(true)
    // Not knowing the build (a failed request, 4.x without `platform`) hides nothing.
    expect(buildAllows(def('webtorrent_stun_server'), null)).toBe(true)
    expect(buildAllows(def('mark_of_the_web'), { libtorrent: '2.0.11.0' })).toBe(true)
    expect(buildAllows(def('webtorrent_stun_server'), { libtorrent: 'unknown' })).toBe(true)
    expect(buildAllows(def('save_path'), lt12)).toBe(true)
  })
})
