// @vitest-environment node
import { afterEach, describe, expect, it } from 'vitest'
import { API_5_0 } from '../../mock/version'
import { startMock, type Harness } from './harness'

let h: Harness
afterEach(() => h?.close())

// qBittorrent 5.0's answers; webapi216.test.ts has 5.3's (204 / 401, QBT_SID_<port>).
describe('authentication', () => {
  it('answers 403 without a session and "Fails." for wrong credentials', async () => {
    h = await startMock({ api: API_5_0 })
    expect((await h.get('app/version')).status).toBe(403)
    const bad = await h.login('admin', 'nope')
    expect(bad.status).toBe(200)
    expect(bad.text).toBe('Fails.')
    expect((await h.get('app/version')).status).toBe(403)
  })

  it('signs in with the SID cookie and signs out', async () => {
    h = await startMock({ api: API_5_0 })
    const r = await h.login()
    expect(r.text).toBe('Ok.')
    const cookie = r.headers.get('set-cookie') ?? ''
    expect(cookie).toMatch(/^SID=[\w-]{32}; HttpOnly; path=\/; SameSite=Strict$/)
    const v = await h.get('app/version')
    expect(v.status).toBe(200)
    expect(v.text).toBe('v5.0.3')
    expect((await h.get('app/webapiVersion')).text).toBe('2.11.2')
    expect((await h.post('auth/logout')).status).toBe(200)
    expect((await h.get('app/version')).status).toBe(403)
  })

  it('bans the address after five failures and lifts the ban after the ban duration', async () => {
    h = await startMock({ api: API_5_0 })
    for (let i = 0; i < 5; i++) expect((await h.login('admin', 'wrong')).text).toBe('Fails.')
    const banned = await h.login()
    expect(banned.status).toBe(403)
    expect(banned.text).toMatch(/banned/)
    h.advance(61_000)
    expect((await h.login()).text).toBe('Ok.')
    const log = (await h.get('log/main')).json<{ message: string; type: number }[]>()
    expect(log.some((e) => e.type === 4 && /login failure/.test(e.message))).toBe(true)
  })

  it('expires idle sessions after the session timeout', async () => {
    h = await startMock({ api: API_5_0 })
    await h.login()
    h.advance(3_601_000)
    expect((await h.get('app/version')).status).toBe(403)
  })

  it('takes a new WebUI password from setPreferences', async () => {
    h = await startMock({ api: API_5_0 })
    await h.login()
    await h.post('app/setPreferences', { json: JSON.stringify({ web_ui_password: 'correct horse' }) })
    h.dropCookie()
    expect((await h.login()).text).toBe('Fails.')
    expect((await h.login('admin', 'correct horse')).text).toBe('Ok.')
    const prefs = (await h.get('app/preferences')).json<Record<string, unknown>>()
    expect('web_ui_password' in prefs).toBe(false)
  })
})

describe('request handling', () => {
  it('answers 404 for unknown endpoints, 405 for GET on actions, 400 for missing parameters', async () => {
    h = await startMock({ api: API_5_0 })
    await h.login()
    expect((await h.get('torrents/nope')).status).toBe(404)
    const get = await h.get('torrents/stop', { hashes: 'all' })
    expect(get.status).toBe(405)
    expect((await h.post('torrents/stop')).status).toBe(400)
    expect((await h.get('torrents/properties')).status).toBe(400)
    expect((await h.get('torrents/properties', { hash: 'f'.repeat(40) })).status).toBe(404)
    // Readers answer POST too.
    expect((await h.post('app/version')).text).toBe('v5.0.3')
  })

  it('goes away after app/shutdown and comes back with no sessions', async () => {
    h = await startMock({ api: API_5_0 })
    await h.login()
    expect((await h.post('app/shutdown')).status).toBe(200)
    await expect(h.get('app/version')).rejects.toThrow()
    h.advance(31_000)
    expect((await h.get('app/version')).status).toBe(403)
  })
})
