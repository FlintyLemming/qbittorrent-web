// @vitest-environment node
// qBittorrent 5.3 (Web API 2.16.2, the mock's default) and the versions in between, checked against release-5.3.0's
// WebAPI_Changelog.md and src/webui. The 5.0 answers stay covered by auth / add / torrents / fidelity.test.ts.
import { createHash } from 'node:crypto'
import { afterEach, describe, expect, it } from 'vitest'
import { bencode } from '../../mock/bencode'
import { API_5_0, DEFAULT_API } from '../../mock/version'
import { startMock, T0, type Harness } from './harness'

type Info = Record<string, unknown> & { hash: string; name: string; state: string }
type AddResult = { success_count: number; failure_count: number; pending_count: number; added_torrent_ids: string[] }
type Tracker = { url: string; tier: number; status: number; msg: string; updating?: boolean }

let h: Harness
afterEach(() => h?.close())

async function start(api = DEFAULT_API): Promise<Harness> {
  h = await startMock({ api })
  await h.login()
  return h
}

const hashOf = (name: string): string => [...h.world.torrents.values()].find((t) => t.name === name)!.hash
const info = async (hash: string): Promise<Info> => (await h.get('torrents/info', { hashes: hash })).json<Info[]>()[0]!
const trackers = async (hash: string): Promise<Tracker[]> => (await h.get('torrents/trackers', { hash })).json<Tracker[]>().slice(3)

function torrentFile(name: string): { form: FormData; hash: string } {
  const info = { name, 'piece length': 16384, length: 40_000, pieces: new Uint8Array(20 * 3) }
  const bytes = bencode({ announce: 'udp://tracker.example.org:1337/announce', info })
  const form = new FormData()
  form.append('torrents', new Blob([bytes]), `${name}.torrent`)
  return { form, hash: createHash('sha1').update(bencode(info)).digest('hex') }
}

describe('versions', () => {
  it('is qBittorrent 5.3.0 with Web API 2.16.2 by default, 5.2 for 2.15.1', async () => {
    await start()
    expect(DEFAULT_API).toBe('2.16.2')
    expect((await h.get('app/version')).text).toBe('v5.3.0')
    expect((await h.get('app/webapiVersion')).text).toBe('2.16.2')
    await h.close()
    await start('2.15.1')
    expect((await h.get('app/version')).text).toBe('v5.2.4')
  })
})

describe('auth/login since Web API 2.14', () => {
  it('answers 204 with a QBT_SID_<port> cookie, 401 for wrong credentials, 403 once banned', async () => {
    h = await startMock()
    const bad = await h.login('admin', 'nope')
    expect(bad.status).toBe(401)
    expect(bad.headers.get('set-cookie')).toBeNull()
    const r = await h.login()
    expect(r.status).toBe(204)
    expect(r.text).toBe('')
    expect(r.headers.get('content-type')).toBeNull()
    expect(r.headers.get('set-cookie')).toMatch(/^QBT_SID_8080=[\w-]{32}; HttpOnly; path=\/; SameSite=Strict$/)
    expect((await h.get('app/version')).status).toBe(200)
    // Signed in already: success whatever the credentials, and the session stays.
    const again = await h.login('admin', 'whatever')
    expect(again.status).toBe(204)
    expect(again.headers.get('set-cookie')).toBeNull()
    expect((await h.post('auth/logout')).status).toBe(200)
    expect((await h.get('app/version')).status).toBe(403)

    for (let i = 0; i < 5; i++) expect((await h.login('admin', 'wrong')).status).toBe(401)
    const banned = await h.login()
    expect(banned.status).toBe(403)
    expect(banned.text).toMatch(/banned/)
    h.advance(61_000)
    expect((await h.login()).status).toBe(204)
  })

  it('keeps at most web_ui_sessions_count_limit sessions (2.16), dropping the least recently used', async () => {
    h = await startMock()
    await h.login()
    const first = h.cookie()
    for (let i = 0; i < 15; i++) {
      h.dropCookie()
      await h.login()
    }
    expect(h.world.sessions.size).toBe(15)
    expect((await fetch(`${h.base}app/version`, { headers: { Cookie: first } })).status).toBe(403)
    expect((await h.get('app/version')).status).toBe(200)
  })

  it('says "Endpoint does not exist" for an unknown action of a known scope (2.14)', async () => {
    await start()
    const gone = await h.post('torrents/pause', { hashes: 'all' })
    expect(gone.status).toBe(404)
    expect(gone.text).toBe('Endpoint does not exist')
    expect((await h.get('nothing/here')).text).toBe('Not Found')
    await h.close()
    await start(API_5_0)
    expect((await h.get('torrents/nope')).text).toBe('Not Found')
  })
})

describe('torrents/add since Web API 2.14', () => {
  it('answers counts and the added ids; 202 while URLs are pending; 409 when nothing was added', async () => {
    await start()
    const magnet = `magnet:?xt=urn:btih:${'1'.repeat(40)}&dn=Big+Buck+Bunny`
    const r = await h.post('torrents/add', { urls: magnet })
    expect(r.status).toBe(200)
    expect(r.headers.get('content-type')).toBe('application/json')
    expect(r.json<AddResult>()).toEqual({ success_count: 1, failure_count: 0, pending_count: 0, added_torrent_ids: ['1'.repeat(40)] })
    // The same magnet again, or junk: nothing added.
    const dup = await h.post('torrents/add', { urls: magnet })
    expect(dup.status).toBe(409)
    expect(dup.text).toBe('Conflict')
    expect((await h.post('torrents/add', { urls: 'not a link' })).status).toBe(409)
    // A .torrent URL is downloaded first: pending, its hash unknown yet.
    const url = await h.post('torrents/add', { urls: `https://distrowatch.com/dwres/torrents/MX-23.4_x64.iso.torrent\n${magnet}` })
    expect(url.status).toBe(202)
    expect(url.json<AddResult>()).toEqual({ success_count: 0, failure_count: 1, pending_count: 1, added_torrent_ids: [] })
    const mixed = await h.post('torrents/add', { urls: ['2'.repeat(40), magnet, 'junk'].join('\n') })
    expect(mixed.status).toBe(200)
    expect(mixed.json<AddResult>()).toEqual({ success_count: 1, failure_count: 2, pending_count: 0, added_torrent_ids: ['2'.repeat(40)] })
    // Files count the same way.
    const { form, hash } = torrentFile('Counted')
    expect((await h.postForm('torrents/add', form)).json<AddResult>().added_torrent_ids).toEqual([hash])
    const again = torrentFile('Counted')
    expect((await h.postForm('torrents/add', again.form)).status).toBe(409)
  })

  it('takes seedMode from 2.16 and skip_checking before', async () => {
    await start()
    const a = torrentFile('Seeded')
    a.form.append('seedMode', 'true')
    await h.postForm('torrents/add', a.form)
    const b = torrentFile('Not skipped')
    b.form.append('skip_checking', 'true')
    await h.postForm('torrents/add', b.form)
    // Taken as complete at once, or checked first.
    expect(await info(a.hash)).toMatchObject({ progress: 1, completion_on: Math.floor(T0 / 1000) })
    expect((await info(b.hash)).state).toBe('checkingDL')
    await h.close()

    await start('2.15.1')
    const c = torrentFile('Skipped')
    c.form.append('skip_checking', 'true')
    expect((await h.postForm('torrents/add', c.form)).status).toBe(200)
    const d = torrentFile('Seed mode unknown')
    d.form.append('seedMode', 'true')
    await h.postForm('torrents/add', d.form)
    expect((await info(c.hash)).progress).toBe(1)
    expect((await info(d.hash)).state).toBe('checkingDL')
  })

  it('stores the share limit action and mode it is given ("Default" for anything unknown)', async () => {
    await start()
    await h.post('torrents/add', { urls: '3'.repeat(40), ratioLimit: 1.5, shareLimitAction: 'RemoveWithContent', shareLimitsMode: 'MatchAll' })
    expect(await info('3'.repeat(40))).toMatchObject({ ratio_limit: 1.5, max_ratio: 1.5, share_limit_action: 'RemoveWithContent', share_limits_mode: 'MatchAll' })
    await h.post('torrents/add', { urls: '4'.repeat(40), shareLimitAction: 'Explode', shareLimitsMode: 'matchall' })
    expect(await info('4'.repeat(40))).toMatchObject({ share_limit_action: 'Default', share_limits_mode: 'Default' })
  })

  it('still says "Ok." / "Fails." on 2.13 (before the JSON answer)', async () => {
    await start('2.13.0')
    expect((await h.post('torrents/add', { urls: '5'.repeat(40) })).text).toBe('Ok.')
    expect((await h.post('torrents/add', { urls: '5'.repeat(40) })).text).toBe('Fails.')
    expect((await h.login('admin', 'adminadmin')).text).toBe('Ok.')
  })
})

describe('torrents/setShareLimits', () => {
  it('requires shareLimitAction (2.12) and shareLimitsMode (2.15.3), and stores them', async () => {
    await start()
    const tos = hashOf('Tears of Steel')
    const base = { hashes: tos, ratioLimit: 2, seedingTimeLimit: 60, inactiveSeedingTimeLimit: -2 }
    const noAction = await h.post('torrents/setShareLimits', { ...base, shareLimitsMode: 'MatchAny' })
    expect(noAction.status).toBe(400)
    expect(noAction.text).toMatch(/shareLimitAction/)
    expect((await h.post('torrents/setShareLimits', { ...base, shareLimitAction: 'Stop' })).status).toBe(400)
    expect((await h.post('torrents/setShareLimits', { ...base, shareLimitAction: 'Remove', shareLimitsMode: 'MatchAll' })).status).toBe(200)
    expect(await info(tos)).toMatchObject({ ratio_limit: 2, seeding_time_limit: 60, share_limit_action: 'Remove', share_limits_mode: 'MatchAll' })
    // What qBittorrent does not know becomes "Default".
    await h.post('torrents/setShareLimits', { ...base, shareLimitAction: 'nope', shareLimitsMode: 'Default' })
    expect(await info(tos)).toMatchObject({ share_limit_action: 'Default', share_limits_mode: 'Default' })
    const sync = (await h.get('sync/maindata', { rid: 0 })).json<{ torrents: Record<string, Record<string, unknown>> }>()
    expect(sync.torrents[tos]).toMatchObject({ share_limit_action: 'Default', share_limits_mode: 'Default' })
  })

  it('wants only the action on 2.12, and neither field nor parameter exists on 5.0/5.1', async () => {
    await start('2.12.0')
    const tos = hashOf('Tears of Steel')
    const base = { hashes: tos, ratioLimit: 2, seedingTimeLimit: 60, inactiveSeedingTimeLimit: -2 }
    expect((await h.post('torrents/setShareLimits', base)).status).toBe(400)
    expect((await h.post('torrents/setShareLimits', { ...base, shareLimitAction: 'EnableSuperSeeding' })).status).toBe(200)
    const t = await info(tos)
    expect(t.share_limit_action).toBe('EnableSuperSeeding')
    expect(t).not.toHaveProperty('share_limits_mode')
    await h.close()
    await start('2.11.4')
    expect((await h.post('torrents/setShareLimits', { hashes: tos, ratioLimit: 2, seedingTimeLimit: 60, inactiveSeedingTimeLimit: -2 })).status).toBe(200)
    expect(await info(tos)).not.toHaveProperty('share_limit_action')
  })
})

describe('torrents/editTracker since Web API 2.13', () => {
  it('names the tracker by url, changes its URL and/or tier, and answers 204', async () => {
    await start()
    const arch = hashOf('archlinux-2024.12.01-x86_64.iso')
    expect((await h.post('torrents/addTrackers', { hash: arch, urls: 'udp://a.example.org:1/announce\nudp://b.example.org:2/announce' })).status).toBe(204)
    const a = 'udp://a.example.org:1/announce'
    // origUrl is gone: url is required.
    expect((await h.post('torrents/editTracker', { hash: arch, origUrl: a, newUrl: 'udp://c.example.org:3/announce' })).status).toBe(400)
    expect((await h.post('torrents/editTracker', { hash: arch, url: a })).text).toBe('Must specify at least one of [newUrl, tier]')
    expect((await h.post('torrents/editTracker', { hash: arch, url: a, tier: 'x' })).status).toBe(400)
    expect((await h.post('torrents/editTracker', { hash: arch, url: a, tier: 256 })).status).toBe(400)
    expect((await h.post('torrents/editTracker', { hash: arch, url: a, newUrl: 'not a url' })).status).toBe(400)
    expect((await h.post('torrents/editTracker', { hash: 'f'.repeat(40), url: a, tier: 1 })).status).toBe(404)
    expect((await h.post('torrents/editTracker', { hash: arch, url: 'udp://zzz.example.org/announce', tier: 1 })).text).toBe('Tracker not found')
    expect((await h.post('torrents/editTracker', { hash: arch, url: a, newUrl: 'udp://b.example.org:2/announce' })).text).toBe('New tracker URL already exists')
    // Nothing to change is fine.
    expect((await h.post('torrents/editTracker', { hash: arch, url: a, newUrl: a })).status).toBe(204)

    const edit = await h.post('torrents/editTracker', { hash: arch, url: a, newUrl: 'udp://c.example.org:3/announce', tier: 4 })
    expect(edit.status).toBe(204)
    expect(edit.text).toBe('')
    expect((await trackers(arch)).map((t) => [t.url, t.tier])).toEqual([
      ['udp://c.example.org:3/announce', 4],
      ['udp://b.example.org:2/announce', 0],
    ])
    expect((await h.post('torrents/editTracker', { hash: arch, url: 'udp://b.example.org:2/announce', tier: 7 })).status).toBe(204)
    expect((await trackers(arch))[1]!.tier).toBe(7)
  })

  it('answers 204 for tracker and tag changes from 2.11.8 (200 before), and takes several hashes from 2.11.9', async () => {
    await start()
    const arch = hashOf('archlinux-2024.12.01-x86_64.iso')
    const sintel = hashOf('Sintel')
    const url = 'udp://many.example.org:9/announce'
    expect((await h.post('torrents/addTrackers', { hash: `${arch}|${sintel}|${'0'.repeat(40)}`, urls: url })).status).toBe(204)
    expect((await trackers(arch)).map((t) => t.url)).toContain(url)
    expect((await trackers(sintel)).map((t) => t.url)).toContain(url)
    expect((await h.post('torrents/removeTrackers', { hash: '*', urls: encodeURIComponent(url) })).status).toBe(204)
    expect((await trackers(sintel)).map((t) => t.url)).not.toContain(url)
    expect((await h.post('torrents/setTags', { hashes: arch, tags: 'iso' })).status).toBe(204)
    await h.close()

    await start('2.11.4')
    expect((await h.post('torrents/setTags', { hashes: arch, tags: 'iso' })).status).toBe(200)
    expect((await h.post('torrents/addTrackers', { hash: arch, urls: url })).status).toBe(200)
    // One torrent only before 2.11.9.
    expect((await h.post('torrents/addTrackers', { hash: `${arch}|${sintel}`, urls: url })).status).toBe(404)
  })
})

describe('other 5.2 / 5.3 endpoints', () => {
  it('sets comments (2.12.1, 204)', async () => {
    await start()
    const tos = hashOf('Tears of Steel')
    expect((await h.post('torrents/setComment', { hashes: tos, comment: '  Watched in 4K  ' })).status).toBe(204)
    expect((await info(tos)).comment).toBe('Watched in 4K')
    expect((await h.get('torrents/properties', { hash: tos })).json<{ comment: string }>().comment).toBe('Watched in 4K')
    await h.close()
    await start('2.11.4')
    expect((await h.post('torrents/setComment', { hashes: tos, comment: 'x' })).status).toBe(404)
  })

  it('gets and sets the four global limits at once (2.16)', async () => {
    await start()
    expect((await h.get('transfer/getSpeedLimits')).json()).toEqual({ up_limit: 5_242_880, dl_limit: 0, alt_up_limit: 524_288, alt_dl_limit: 2_097_152 })
    expect((await h.post('transfer/setSpeedLimits', { up_limit: 1, dl_limit: 2, alt_up_limit: 3 })).status).toBe(400)
    expect((await h.post('transfer/setSpeedLimits', { up_limit: 1024, dl_limit: -5, alt_up_limit: 3072, alt_dl_limit: 4096 })).status).toBe(204)
    expect((await h.get('transfer/getSpeedLimits')).json()).toEqual({ up_limit: 1024, dl_limit: 0, alt_up_limit: 3072, alt_dl_limit: 4096 })
    expect((await h.get('transfer/uploadLimit')).text).toBe('1024')
    await h.close()
    await start('2.15.1')
    expect((await h.get('transfer/getSpeedLimits')).status).toBe(404)
  })

  it('pauses and resumes the whole session (2.16.2): no transfers, trackers reset, session_state true', async () => {
    await start()
    type Main = { rid: number; server_state: Record<string, unknown>; torrents: Record<string, Record<string, unknown>> }
    const full = (await h.get('sync/maindata', { rid: 0 })).json<Main>()
    expect(full.server_state.session_state).toBe(false)
    expect(Number(full.server_state.dl_info_speed)).toBeGreaterThan(0)
    expect((await h.post('transfer/pauseSession')).status).toBe(204)
    h.advance(3000)
    const paused = (await h.get('sync/maindata', { rid: 0 })).json<Main>()
    expect(paused.server_state).toMatchObject({ session_state: true, dl_info_speed: 0, up_info_speed: 0, total_peer_connections: 0 })
    const ubuntu = hashOf('ubuntu-24.04.1-desktop-amd64.iso')
    // Torrents are not stopped, just idle.
    expect(paused.torrents[ubuntu]).toMatchObject({ state: 'stalledDL', dlspeed: 0, has_other_announce_error: false })
    expect((await trackers(ubuntu)).every((t) => t.status === 1 && !t.updating)).toBe(true)
    expect((await h.get('sync/torrentPeers', { hash: ubuntu, rid: 0 })).json<{ peers: object }>().peers).toEqual({})
    expect((await h.post('transfer/resumeSession')).status).toBe(204)
    h.advance(3000)
    const resumed = (await h.get('sync/maindata', { rid: 0 })).json<Main>()
    expect(resumed.server_state.session_state).toBe(false)
    expect(resumed.torrents[ubuntu]!.state).toBe('downloading')
    expect((await trackers(ubuntu)).map((t) => t.status)).toEqual([2, 6])
    await h.close()
    await start('2.16.1')
    expect((await h.post('transfer/pauseSession')).status).toBe(404)
    expect((await h.get('sync/maindata', { rid: 0 })).json<Main>().server_state).not.toHaveProperty('session_state')
  })

  it('reports what each search job looks for (2.16.1)', async () => {
    await start()
    const { id } = (await h.post('search/start', { pattern: 'debian', plugins: 'enabled', category: 'all' })).json<{ id: number }>()
    const [job] = (await h.get('search/status', { id })).json<Record<string, unknown>[]>()
    expect(job).toMatchObject({ id, status: 'Running', pattern: 'debian', category: 'all' })
    expect(Array.isArray(job!.plugins) && job!.plugins.length).toBeGreaterThan(0)
    expect((await h.get('search/status', { id: 0 })).json<unknown[]>()).toHaveLength(1)
  })
})
