// @vitest-environment node
// What qBittorrent 5.3 (Web API 2.16.2) reports — maindata, trackers, peers, categories, preferences — and from which
// version each part appears, per release-5.3.0's WebAPI_Changelog.md and src/webui/api.
import { afterEach, describe, expect, it } from 'vitest'
import { API_5_0, DEFAULT_API } from '../../mock/version'
import { startMock, type Harness } from './harness'

type Obj = Record<string, unknown>
type Main = { rid: number; torrents: Record<string, Obj>; categories?: Record<string, Obj>; server_state: Obj }
type Endpoint = { name: string; updating: boolean; status: number; msg: string; bt_version: number; num_peers: number; next_announce: number; min_announce: number }
type Tracker = { url: string; tier: number; status: number; msg: string; updating: boolean; num_peers: number; next_announce: number; min_announce: number; endpoints: Endpoint[] }

let h: Harness
afterEach(() => h?.close())

async function start(api = DEFAULT_API): Promise<Harness> {
  h = await startMock({ api })
  await h.login()
  return h
}

const hashOf = (name: string): string => [...h.world.torrents.values()].find((t) => t.name === name)!.hash
const main = async (rid = 0): Promise<Main> => (await h.get('sync/maindata', { rid })).json<Main>()
const info = async (hash: string): Promise<Obj> => (await h.get('torrents/info', { hashes: hash })).json<Obj[]>()[0]!
const trackers = async (hash: string): Promise<Tracker[]> => (await h.get('torrents/trackers', { hash })).json<Tracker[]>().slice(3)
const prefs = async (): Promise<Obj> => (await h.get('app/preferences')).json<Obj>()
const setPrefs = (json: Obj) => h.post('app/setPreferences', { json: JSON.stringify(json) })

describe('sync/maindata', () => {
  it('has no use_subcategories from 2.15, request_latency and queued_tracker_announces from 2.16, session_state from 2.16.2', async () => {
    await start()
    const s = (await main()).server_state
    expect(s).not.toHaveProperty('use_subcategories')
    expect(s).toMatchObject({ session_state: false, queueing: true, refresh_interval: 1500 })
    expect(typeof s.request_latency).toBe('number')
    expect(typeof s.queued_tracker_announces).toBe('number')
    // Subcategories are always on: a nested name makes its parents.
    await h.post('torrents/createCategory', { category: 'Video/Talks/2026' })
    expect(Object.keys((await h.get('torrents/categories')).json<Obj>())).toEqual(expect.arrayContaining(['Video', 'Video/Talks', 'Video/Talks/2026']))
    expect((await prefs()).use_subcategories).toBeUndefined()
    await h.close()

    await start('2.15.1')
    const s52 = (await main()).server_state
    for (const k of ['use_subcategories', 'session_state', 'request_latency']) expect(s52, k).not.toHaveProperty(k)
    await h.close()
    await start('2.11.4')
    expect((await main()).server_state.use_subcategories).toBe(true)
  })

  it('flags torrents with tracker warnings, tracker errors and other announce errors (2.11.7)', async () => {
    await start()
    const d = await main()
    const named = (flag: string) =>
      Object.values(d.torrents)
        .filter((t) => t[flag] === true)
        .map((t) => t.name)
        .sort()
    expect(named('has_tracker_warning')).toEqual(['Fedora-Workstation-Live-x86_64-41', 'Night of the Living Dead (1968)'])
    expect(named('has_tracker_error')).toEqual(['openSUSE-Tumbleweed-DVD-x86_64-Snapshot20241211-Media.iso', 'planet-241202.osm.pbf'])
    expect(named('has_other_announce_error')).toEqual(['Sintel', 'ubuntu-24.04.1-desktop-amd64.iso', 'ubuntu-24.04.1-live-server-amd64.iso'])
    for (const t of Object.values(d.torrents)) for (const k of ['has_tracker_warning', 'has_tracker_error', 'has_other_announce_error']) expect(typeof t[k], k).toBe('boolean')
    // maindata only: torrents/info does not have them.
    expect(await info(hashOf('planet-241202.osm.pbf'))).not.toHaveProperty('has_tracker_error')
    // A stopped torrent's trackers are reset: the flag goes away in the next diff.
    const planet = hashOf('planet-241202.osm.pbf')
    await h.post('torrents/stop', { hashes: planet })
    const diff = await main(d.rid)
    expect(diff.torrents[planet]).toMatchObject({ state: 'stoppedUP', has_tracker_error: false })
    await h.close()

    await start('2.11.7')
    expect(Object.values((await main()).torrents).some((t) => t.has_tracker_error === true)).toBe(true)
    await h.close()
    await start('2.11.4')
    expect(Object.values((await main()).torrents)[0]).not.toHaveProperty('has_tracker_warning')
  })

  it('adds the torrent properties of 2.11.7 and the share limit action (2.12) and mode (2.15.3)', async () => {
    await start()
    const sintel = await info(hashOf('Sintel'))
    expect(sintel).toMatchObject({ created_by: 'WebTorrent <https://webtorrent.io>', piece_size: 131072, share_limit_action: 'Default', share_limits_mode: 'Default', connections_limit: 100 })
    expect(sintel.pieces_have).toBe(sintel.pieces_num)
    for (const k of ['connections_count', 'creation_date', 'total_wasted']) expect(typeof sintel[k], k).toBe('number')
    expect(await info(hashOf('Elephants Dream'))).toMatchObject({ share_limit_action: 'EnableSuperSeeding' })
    expect(await info(hashOf('Spring - Blender Open Movie'))).toMatchObject({ share_limits_mode: 'MatchAll' })
    await h.close()
    await start('2.15.1')
    const t52 = await info(hashOf('Elephants Dream'))
    expect(t52.share_limit_action).toBe('EnableSuperSeeding')
    expect(t52).not.toHaveProperty('share_limits_mode')
    await h.close()
    await start('2.11.4')
    const t51 = await info(hashOf('Sintel'))
    for (const k of ['share_limit_action', 'pieces_num', 'created_by', 'connections_count']) expect(t51, k).not.toHaveProperty(k)
  })
})

describe('torrents/trackers since Web API 2.13', () => {
  it('lists endpoints, next and earliest announce, `updating` beside the status, and statuses 5 and 6', async () => {
    await start()
    const ubuntu = await trackers(hashOf('ubuntu-24.04.1-desktop-amd64.iso'))
    expect(ubuntu.map((t) => [t.url, t.status, t.msg, t.updating])).toEqual([
      ['https://torrent.ubuntu.com/announce', 2, '', false],
      ['https://ipv6.torrent.ubuntu.com/announce', 6, 'Network is unreachable', false],
    ])
    const ok = ubuntu[0]!
    expect(ok.next_announce).toBeGreaterThan(Date.parse('2026-12-19T10:00:00Z') / 1000)
    expect(ok.min_announce).toBeLessThan(ok.next_announce)
    expect(ok.endpoints.map((e) => [e.name, e.bt_version, e.status])).toEqual([
      ['192.168.1.20:6881', 1, 2],
      ['[2001:db8:2c4e::20]:6881', 1, 2],
    ])
    // The tracker's figures are the largest of its endpoints'.
    expect(ok.num_peers).toBe(Math.max(...ok.endpoints.map((e) => e.num_peers)))

    const planet = await trackers(hashOf('planet-241202.osm.pbf'))
    const gbitt = planet.find((t) => t.url === 'udp://tracker-udp.gbitt.info:80/announce')!
    expect(gbitt).toMatchObject({ status: 5, msg: 'unregistered torrent', num_peers: -1 })
    // A hybrid torrent announces both info-hashes on every endpoint.
    expect(gbitt.endpoints.map((e) => e.bt_version)).toEqual([1, 2, 1, 2])
    const fedora = (await trackers(hashOf('Fedora-Workstation-Live-x86_64-41')))[0]!
    expect(fedora.status).toBe(2)
    expect(fedora.msg).toMatch(/retired/)
    expect(fedora.endpoints.map((e) => e.msg !== '')).toEqual([true, false])

    // A stopped torrent: reset, nothing known.
    expect((await trackers(hashOf('debian-12.8.0-amd64-DVD-1.iso')))[0]).toEqual({
      url: 'http://bttracker.debian.org:6969/announce',
      tier: 0,
      updating: false,
      status: 1,
      msg: '',
      num_peers: -1,
      num_seeds: -1,
      num_leeches: -1,
      num_downloaded: -1,
      next_announce: 0,
      min_announce: 0,
      endpoints: [],
    })
  })

  it('keeps the last status while updating (no status 3), and "not contacted" until a new tracker answers', async () => {
    await start()
    const sintel = hashOf('Sintel')
    await h.post('torrents/reannounce', { hashes: sintel })
    const during = await trackers(sintel)
    expect(during.every((t) => t.updating)).toBe(true)
    expect(during.find((t) => t.url === 'udp://explodie.org:6969')!.status).toBe(2)
    expect(during.some((t) => t.status === 3)).toBe(false)
    h.advance(3000)
    expect((await trackers(sintel)).every((t) => !t.updating)).toBe(true)

    const arch = hashOf('archlinux-2024.12.01-x86_64.iso')
    await h.post('torrents/addTrackers', { hash: arch, urls: 'udp://fresh.example.net:6969/announce' })
    expect((await trackers(arch))[0]).toMatchObject({ status: 1, updating: true, next_announce: 0 })
    h.advance(3000)
    expect((await trackers(arch))[0]).toMatchObject({ status: 2, updating: false })
    // A failure picks its status: an unknown host is "not working" (4).
    await h.post('torrents/addTrackers', { hash: arch, urls: 'udp://gone.invalid:1/announce' })
    h.advance(3000)
    expect((await trackers(arch))[1]).toMatchObject({ status: 4, msg: 'Host not found (authoritative)' })
  })
})

describe('sync/torrentPeers', () => {
  type Peers = { peers: Record<string, Obj> }
  async function allPeers(): Promise<[string, Obj][]> {
    const out: [string, Obj][] = []
    for (const t of h.world.torrents.values()) out.push(...Object.entries((await h.get('sync/torrentPeers', { hash: t.hash, rid: 0 })).json<Peers>().peers))
    return out
  }

  it('lists I2P peers by destination (2.13), host names (2.15.1) and contributions (2.16)', async () => {
    await start()
    const peers = await allPeers()
    const i2p = peers.filter(([, p]) => p.i2p_dest)
    expect(i2p.length).toBeGreaterThan(0)
    for (const [key, p] of i2p) {
      expect(key).toMatch(/^[a-z2-7]{52}\.b32\.i2p$/)
      expect(p.i2p_dest).toBe(key)
      for (const k of ['ip', 'port', 'host_name', 'country', 'country_code']) expect(p, k).not.toHaveProperty(k)
    }
    const ip = peers.filter(([, p]) => !p.i2p_dest)
    for (const [key, p] of ip) {
      expect(key).toBe(String(p.ip).includes(':') ? `[${p.ip}]:${p.port}` : `${p.ip}:${p.port}`)
      expect(typeof p.host_name).toBe('string')
      expect(typeof p.contribution).toBe('number')
    }
    const named = ip.filter(([, p]) => p.host_name !== '')
    expect(named.length).toBeGreaterThan(0)
    expect(named.length).toBeLessThan(ip.length)
    expect(named.every(([, p]) => /\.(example\.(net|com|org)|lan)$/.test(String(p.host_name)))).toBe(true)
    expect(ip.some(([, p]) => Number(p.contribution) > 0)).toBe(true)

    // Without host name or country resolution: '' and nulls.
    await setPrefs({ resolve_peer_host_names: false, resolve_peer_countries: false })
    const ubuntu = hashOf('ubuntu-24.04.1-desktop-amd64.iso')
    const plain = Object.values((await h.get('sync/torrentPeers', { hash: ubuntu, rid: 0 })).json<Peers>().peers).filter((p) => !p.i2p_dest)
    expect(plain.every((p) => p.host_name === '' && p.country === null && p.country_code === null)).toBe(true)
  })

  it('shows no I2P peers before 2.13 or with I2P off, and no host names before 2.15.1', async () => {
    await start('2.13.0')
    const peers = await allPeers()
    expect(peers.some(([, p]) => p.i2p_dest)).toBe(true)
    expect(peers.some(([, p]) => 'host_name' in p || 'contribution' in p)).toBe(false)
    await setPrefs({ i2p_enabled: false })
    expect((await allPeers()).some(([, p]) => p.i2p_dest)).toBe(false)
    await h.close()
    await start(API_5_0)
    expect((await allPeers()).every(([key]) => /:\d+$/.test(key))).toBe(true)
  })
})

describe('categories', () => {
  it('carry download_path null (2.11.10) and their share limits (2.16.2), which torrents in them follow', async () => {
    await start()
    const cats = (await h.get('torrents/categories')).json<Record<string, Obj>>()
    expect(cats.Linux).toEqual({
      name: 'Linux',
      savePath: '/downloads/Linux',
      download_path: null,
      ratio_limit: -2,
      seeding_time_limit: -2,
      inactive_seeding_time_limit: -2,
      share_limit_action: 'Default',
      share_limits_mode: 'Default',
    })
    expect(cats.Music).toMatchObject({ ratio_limit: 10, share_limit_action: 'Stop' })
    const nin = hashOf('Nine Inch Nails - Ghosts I-IV (2008) [FLAC]')
    expect(await info(nin)).toMatchObject({ ratio_limit: -2, max_ratio: 10 })

    // Created with limits; a subcategory fills its "Default"s from its parent.
    const r = await h.post('torrents/createCategory', { category: 'Music/Live', savePath: '', seedingTimeLimit: 60, shareLimitsMode: 'MatchAll' })
    expect(r.status).toBe(200)
    await h.post('torrents/setCategory', { hashes: nin, category: 'Music/Live' })
    expect(await info(nin)).toMatchObject({ max_ratio: 10, max_seeding_time: 60 })
    // The torrent's own limit wins.
    await h.post('torrents/setShareLimits', { hashes: nin, ratioLimit: 3, seedingTimeLimit: -2, inactiveSeedingTimeLimit: -2, shareLimitAction: 'Default', shareLimitsMode: 'Default' })
    expect(await info(nin)).toMatchObject({ max_ratio: 3, max_seeding_time: 60 })

    const invalid: Record<string, string | number>[] = [{ ratioLimit: -3 }, { ratioLimit: 'x' }, { seedingTimeLimit: -5 }, { shareLimitAction: 'Explode' }, { shareLimitsMode: 'matchall' }]
    for (const bad of invalid)
      expect((await h.post('torrents/createCategory', { category: 'Bad', ...bad })).status, JSON.stringify(bad)).toBe(400)
    expect(Object.keys((await h.get('torrents/categories')).json<Obj>())).not.toContain('Bad')
  })

  it('edits only what is given on 5.3, answers 404 for an unknown one (2.15.1), 409 before', async () => {
    await start()
    const { rid } = await main()
    expect((await h.post('torrents/editCategory', { category: 'Datasets', ratioLimit: 1.5, shareLimitAction: 'Remove' })).status).toBe(200)
    const d = await main(rid)
    expect(d.categories).toEqual({ Datasets: { ratio_limit: 1.5, share_limit_action: 'Remove' } })
    // downloadPathEnabled '' goes back to the default behaviour.
    await h.post('torrents/editCategory', { category: 'Datasets', downloadPathEnabled: '' })
    expect((await h.get('torrents/categories')).json<Record<string, Obj>>().Datasets).toMatchObject({ savePath: '/data/datasets', download_path: null, ratio_limit: 1.5 })
    const nope = await h.post('torrents/editCategory', { category: 'Nope', savePath: '/x' })
    expect(nope.status).toBe(404)
    expect(nope.text).toBe('Category does not exist')
    await h.close()

    await start('2.15.1')
    expect((await h.post('torrents/editCategory', { category: 'Nope', savePath: '/x' })).status).toBe(404)
    // Before 5.3 the save path is required, and no share limits exist.
    expect((await h.post('torrents/editCategory', { category: 'Datasets' })).status).toBe(400)
    const cats = (await h.get('torrents/categories')).json<Record<string, Obj>>()
    expect(cats.Linux).toEqual({ name: 'Linux', savePath: '/downloads/Linux', download_path: null })
    await h.close()
    await start('2.11.4')
    expect((await h.post('torrents/editCategory', { category: 'Nope', savePath: '/x' })).status).toBe(409)
    expect((await h.get('torrents/categories')).json<Record<string, Obj>>().Linux).toEqual({ name: 'Linux', savePath: '/downloads/Linux' })
  })
})

describe('share limits in the simulation', () => {
  it('needs every set limit with MatchAll, any with MatchAny, and acts as the torrent says', async () => {
    await start()
    const sintel = hashOf('Sintel')
    const elephants = hashOf('Elephants Dream')
    // Sintel is at ratio 12, seeding for about 130 days: the year is not reached.
    await setPrefs({ max_ratio: 2, max_seeding_time: 525_600, share_limits_mode: 'MatchAll' })
    expect(await prefs()).toMatchObject({ max_ratio_enabled: true, max_ratio: 2, max_seeding_time_enabled: true, share_limits_mode: 'MatchAll' })
    h.advance(2000)
    expect((await info(sintel)).state).toBe('uploading')
    await setPrefs({ share_limits_mode: 'MatchAny' })
    h.advance(2000)
    expect((await info(sintel)).state).toBe('stoppedUP')
    // Elephants Dream has its own action: super seeding instead of stopping.
    expect(await info(elephants)).toMatchObject({ super_seeding: true, state: 'stalledUP' })
    const log = (await h.get('log/main')).json<{ message: string }[]>()
    expect(log.some((e) => e.message === 'Torrent reached the share ratio limit. Torrent stopped. Torrent: "Sintel".')).toBe(true)
    expect(log.some((e) => e.message === 'Torrent reached the share ratio limit. Super seeding enabled. Torrent: "Elephants Dream".')).toBe(true)
  })
})

describe('app/preferences', () => {
  it('has the key set of each version: 202 (4.6), 212 (5.0), 221 (5.1), 223 (5.2), 241 (5.3)', async () => {
    const counts: [string, number][] = [
      ['2.9.3', 202],
      ['2.11.2', 212],
      ['2.11.4', 221],
      ['2.15.1', 223],
      ['2.16.2', 241],
    ]
    for (const [api, n] of counts) {
      await start(api)
      expect(Object.keys(await prefs()).length, api).toBe(n)
      await h.close()
    }
    await start()
    const p = await prefs()
    for (const k of ['export_dir', 'export_dir_fin', 'mail_notification_ssl_enabled', 'use_subcategories', 'start_paused_enabled', 'python']) expect(p, k).not.toHaveProperty(k)
    expect(p).toMatchObject({
      mail_notification_encryption_type: 'SMTPS',
      torrent_files_backup_enabled: false,
      web_ui_sessions_count_limit: 15,
      share_limits_mode: 'MatchAny',
      confirm_remove_all_tags: true,
      i2p_pex_enabled: true,
      webtorrent_stun_server: 'stun.l.google.com:19302',
      max_ratio_enabled: false,
      max_ratio: -1,
      python_executable_path: '',
      start_paused: false,
    })
    await h.close()
    await start('2.15.1')
    const p52 = await prefs()
    expect(p52).toMatchObject({ export_dir: '', mail_notification_ssl_enabled: false, resolve_peer_host_names: true, web_ui_api_key: '' })
    expect(p52).not.toHaveProperty('share_limits_mode')
    expect(p52).not.toHaveProperty('torrent_files_backup_dir')
  })

  it('applies the share limit rule of 2.11.6+: enabled=false wins, a value alone sets the limit', async () => {
    await start()
    await setPrefs({ max_ratio: 1.5 })
    expect(await prefs()).toMatchObject({ max_ratio_enabled: true, max_ratio: 1.5 })
    await setPrefs({ max_ratio_enabled: false, max_ratio: 3 })
    expect(await prefs()).toMatchObject({ max_ratio_enabled: false, max_ratio: -1 })
    // Enabling alone changes nothing: the limit is still none.
    await setPrefs({ max_ratio_enabled: true, max_seeding_time_enabled: true })
    expect(await prefs()).toMatchObject({ max_ratio_enabled: false, max_ratio: -1, max_seeding_time_enabled: false, max_seeding_time: -1 })
    await setPrefs({ max_inactive_seeding_time: 90.7, share_limits_mode: 'Default', mail_notification_encryption_type: 'carrier pigeon', max_ratio_act: 7 })
    expect(await prefs()).toMatchObject({ max_inactive_seeding_time_enabled: true, max_inactive_seeding_time: 90, share_limits_mode: 'MatchAny', mail_notification_encryption_type: 'SMTPS', max_ratio_act: 0 })
    await setPrefs({ share_limits_mode: 'MatchAll', mail_notification_encryption_type: 'STARTTLS', max_ratio_act: 3 })
    expect(await prefs()).toMatchObject({ share_limits_mode: 'MatchAll', mail_notification_encryption_type: 'STARTTLS', max_ratio_act: 3 })
  })

  it('refuses a WebUI password under 6 characters from 2.15, after applying the keys before it', async () => {
    await start()
    const r = await setPrefs({ locale: 'en', web_ui_password: 'short', web_ui_session_timeout: 60 })
    expect(r.status).toBe(400)
    expect(r.text).toBe('WebUI password must be at least 6 characters long')
    expect(await prefs()).toMatchObject({ locale: 'en', web_ui_session_timeout: 3600 })
    h.dropCookie()
    expect((await h.login('admin', 'short')).status).toBe(401)
    expect((await h.login()).status).toBe(204)
    await h.close()
    // 5.1 takes any password.
    await start('2.11.4')
    expect((await setPrefs({ web_ui_password: 'abc' })).status).toBe(200)
    h.dropCookie()
    expect((await h.login('admin', 'abc')).text).toBe('Ok.')
  })

  it('applies the older rule before 2.11.6: only *_enabled counts, taking the value sent with it', async () => {
    await start(API_5_0)
    await setPrefs({ max_ratio: 1.5 })
    expect(await prefs()).toMatchObject({ max_ratio_enabled: false, max_ratio: -1 })
    await setPrefs({ max_ratio_enabled: true, max_ratio: 2.5 })
    expect(await prefs()).toMatchObject({ max_ratio_enabled: true, max_ratio: 2.5 })
    await setPrefs({ max_seeding_time_enabled: true })
    expect(await prefs()).toMatchObject({ max_seeding_time_enabled: true, max_seeding_time: 0 })
    await setPrefs({ max_ratio_enabled: false })
    expect(await prefs()).toMatchObject({ max_ratio_enabled: false, max_ratio: -1 })
  })
})
