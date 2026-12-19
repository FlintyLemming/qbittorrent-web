// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { API_5_0 } from '../../mock/version'
import { startMock, T0, type Harness } from './harness'

let h: Harness
beforeEach(async () => {
  h = await startMock()
  await h.login()
})
afterEach(() => h.close())

describe('app/*', () => {
  it('reports build info and a complete preference set', async () => {
    // qBittorrent 5.0's build.
    await h.close()
    h = await startMock({ api: API_5_0 })
    await h.login()
    expect((await h.get('app/buildInfo')).json()).toMatchObject({ libtorrent: '2.0.10.0', bitness: 64, platform: 'linux' })
    const prefs = (await h.get('app/preferences')).json<Record<string, unknown>>()
    expect(Object.keys(prefs).length).toBeGreaterThan(190)
    expect(prefs).toMatchObject({ add_stopped_enabled: false, save_path: '/downloads', dl_limit: 0, proxy_type: 'None', web_ui_username: 'admin', refresh_interval: 1500 })
    expect(prefs.start_paused_enabled).toBeUndefined()
    expect(typeof prefs.scan_dirs).toBe('object')
  })

  it('merges known preference keys, coerces types and ignores unknown ones', async () => {
    const r = await h.post('app/setPreferences', { json: JSON.stringify({ save_path: '/srv/torrents', max_active_downloads: '4', dht: false, made_up_key: 1 }) })
    expect(r.status).toBe(200)
    const prefs = (await h.get('app/preferences')).json<Record<string, unknown>>()
    expect(prefs).toMatchObject({ save_path: '/srv/torrents', max_active_downloads: 4, dht: false })
    expect(prefs.made_up_key).toBeUndefined()
    expect((await h.get('app/defaultSavePath')).text).toBe('/srv/torrents')
    expect((await h.post('app/setPreferences', { json: '{nope' })).status).toBe(400)
    h.advance(1000)
    const d = (await h.get('sync/maindata', { rid: 0 })).json<{ server_state: { dht_nodes: number } }>()
    expect(d.server_state.dht_nodes).toBe(0)
  })

  it('lists network interfaces and their addresses', async () => {
    const list = (await h.get('app/networkInterfaceList')).json<{ name: string; value: string }[]>()
    expect(list.map((i) => i.value)).toContain('eth0')
    expect((await h.get('app/networkInterfaceAddressList', { iface: 'lo' })).json()).toEqual(['127.0.0.1', '::1'])
    expect((await h.get('app/networkInterfaceAddressList', { iface: '' })).json<string[]>().length).toBeGreaterThan(4)
  })

  it('lists folders of the pretend disk, including torrent contents', async () => {
    const top = (await h.post('app/getDirectoryContent', { dirPath: '/', mode: 'dirs' })).json<string[]>()
    expect(top).toEqual(expect.arrayContaining(['/config', '/data', '/downloads', '/media', '/mnt']))
    const blender = (await h.post('app/getDirectoryContent', { dirPath: '/media/Movies/Blender', mode: 'all' })).json<string[]>()
    expect(blender).toContain('/media/Movies/Blender/Sintel')
    const files = (await h.post('app/getDirectoryContent', { dirPath: '/media/Movies/Blender/Sintel', mode: 'files' })).json<string[]>()
    expect(files).toContain('/media/Movies/Blender/Sintel/Sintel.mp4')
    expect((await h.post('app/getDirectoryContent', { dirPath: '/nowhere' })).status).toBe(404)
    expect((await h.post('app/getDirectoryContent', { dirPath: 'relative' })).status).toBe(400)
    expect((await h.post('app/getDirectoryContent', { dirPath: '/', mode: 'weird' })).status).toBe(400)
  })
})

describe('transfer/* and log/*', () => {
  it('toggles the alternative limits and sets the limit of the mode in force', async () => {
    expect((await h.get('transfer/speedLimitsMode')).text).toBe('0')
    expect((await h.get('transfer/uploadLimit')).text).toBe('5242880')
    await h.post('transfer/toggleSpeedLimitsMode')
    expect((await h.get('transfer/speedLimitsMode')).text).toBe('1')
    expect((await h.get('transfer/downloadLimit')).text).toBe('2097152')
    await h.post('transfer/setDownloadLimit', { limit: 1048576 })
    const prefs = (await h.get('app/preferences')).json<Record<string, unknown>>()
    expect(prefs).toMatchObject({ alt_dl_limit: 1048576, dl_limit: 0 })
    h.advance(3000)
    const info = (await h.get('transfer/info')).json<Record<string, number | boolean>>()
    expect(info).toMatchObject({ dl_rate_limit: 1048576, connection_status: 'connected' })
    // Those are maindata's server_state only.
    expect(info).not.toHaveProperty('use_alt_speed_limits')
    expect(info).not.toHaveProperty('refresh_interval')
    expect(Number(info.dl_info_speed)).toBeLessThanOrEqual(1048576 + 1)
    await h.post('transfer/setSpeedLimitsMode', { mode: 0 })
    expect((await h.get('transfer/speedLimitsMode')).text).toBe('0')
  })

  it('bans peers into the peer log and the ban list', async () => {
    const before = (await h.get('log/peers')).json<{ id: number }[]>()
    expect(before.length).toBeGreaterThan(10)
    await h.post('transfer/banPeers', { peers: '198.51.100.7:6881|[2001:db8::5]:51413' })
    const after = (await h.get('log/peers', { last_known_id: before.at(-1)!.id })).json<{ ip: string; blocked: boolean }[]>()
    expect(after.map((e) => e.ip)).toEqual(['198.51.100.7', '2001:db8::5'])
    expect(after.every((e) => !e.blocked)).toBe(true)
    const prefs = (await h.get('app/preferences')).json<{ banned_IPs: string }>()
    expect(prefs.banned_IPs.split('\n')).toEqual(['198.51.100.7', '2001:db8::5'])
  })

  it('keeps writing to the main log with every level, and filters by level and id', async () => {
    const first = (await h.get('log/main')).json<{ id: number; type: number; timestamp: number }[]>()
    // Seconds since the epoch, as qBittorrent 4.5+ sends them.
    expect(first.at(-1)!.timestamp).toBeLessThanOrEqual(T0 / 1000)
    expect(first[0]!.timestamp).toBeGreaterThan(T0 / 1000 - 3 * 3600)
    h.advance(10 * 60_000)
    const more = (await h.get('log/main', { last_known_id: first.at(-1)!.id })).json<{ id: number; type: number }[]>()
    expect(more.length).toBeGreaterThan(10)
    expect(more.every((e) => e.id > first.at(-1)!.id)).toBe(true)
    expect(new Set([...first, ...more].map((e) => e.type))).toEqual(new Set([1, 2, 4, 8]))
    const critical = (await h.get('log/main', { normal: false, info: false, warning: false })).json<{ type: number }[]>()
    expect(critical.length).toBeGreaterThan(0)
    expect(critical.every((e) => e.type === 8)).toBe(true)
  })
})
