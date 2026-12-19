import { afterEach, describe, expect, it, vi } from 'vitest'
import { login } from '~/api/auth'

const reply = (status: number, body = '') =>
  vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(status === 204 ? null : body, { status }))

afterEach(() => vi.restoreAllMocks())

describe('auth/login across Web API versions', () => {
  it('signs in on the old "Ok." and on the new empty 200 / 204', async () => {
    reply(200, 'Ok.')
    expect(await login('admin', 'x')).toBe('ok')
    reply(200, '')
    expect(await login('admin', 'x')).toBe('ok')
    reply(204)
    expect(await login('admin', 'x')).toBe('ok')
  })
  it('reads a wrong password from the old "Fails." and the new 401', async () => {
    reply(200, 'Fails.')
    expect(await login('admin', 'x')).toBe('fails')
    reply(401, 'Unauthorized')
    expect(await login('admin', 'x')).toBe('fails')
  })
  it('reports a banned IP and passes other failures on', async () => {
    reply(403, 'Your IP address has been banned after too many failed authentication attempts.')
    expect(await login('admin', 'x')).toBe('banned')
    reply(500, 'boom')
    await expect(login('admin', 'x')).rejects.toMatchObject({ status: 500 })
  })
  it('sends the name and password form-encoded', async () => {
    const f = reply(204)
    await login('admin', 'p&s=s')
    const [url, init] = f.mock.calls[0]!
    expect(String(url)).toMatch(/api\/v2\/auth\/login$/)
    expect(init?.method).toBe('POST')
    expect(String(init?.body)).toBe('username=admin&password=p%26s%3Ds')
  })
})
