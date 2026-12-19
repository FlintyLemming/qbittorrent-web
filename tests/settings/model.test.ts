import { describe, expect, it } from 'vitest'
import type { Preferences } from '~/api/types'
import { isDirect, movedWebUiUrl } from '~/pages/settings/address'
import { proxyOptions } from '~/pages/settings/fields/connection'
import { ALL_CHECKS, ALL_FIELDS, fieldById, groupOf, groupsOf } from '~/pages/settings/groups'
import {
  assess,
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
    // 5.0 names the Python path "python"; SSL torrents and the URL tracker list come with 5.0 and 5.1.
    expect(isPresent(def('python'), { python: '' })).toBe(true)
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
