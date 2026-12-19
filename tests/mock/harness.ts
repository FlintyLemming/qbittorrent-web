/**
 * Runs the mock on a real node:http server (port 0) with a clock the test moves, and talks to it like the WebUI does:
 * form-encoded or multipart POSTs, the session cookie (SID, or QBT_SID_<port> from Web API 2.14) kept between calls.
 * The mock emulates DEFAULT_API (qBittorrent 5.3) unless the test names another version.
 */
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { createMockServer, type MockOptions } from '../../mock/server'
import type { World } from '../../mock/state'
import { DEFAULT_API } from '../../mock/version'

export interface Reply {
  status: number
  text: string
  headers: Headers
  json<T = unknown>(): T
}

export interface Harness {
  world: World
  /** The API root ("http://127.0.0.1:port/api/v2/"). */
  base: string
  /** The Cookie header value for the current session. */
  cookie(): string
  /** Moves the mock's clock forward. */
  advance(ms: number): void
  get(path: string, params?: Record<string, string | number | boolean>): Promise<Reply>
  post(path: string, params?: Record<string, string | number | boolean>): Promise<Reply>
  postForm(path: string, form: FormData): Promise<Reply>
  login(user?: string, pass?: string): Promise<Reply>
  /** Forgets the session cookie. */
  dropCookie(): void
  close(): Promise<void>
}

export const T0 = Date.parse('2026-12-19T10:00:00Z')

export async function startMock(opts: Omit<MockOptions, 'now'> = {}): Promise<Harness> {
  let now = T0
  // Explicit defaults: QBT_MOCK_API / QBT_MOCK_NO_PYTHON set in the shell must not change what the tests see.
  const { handler, world } = createMockServer({ api: DEFAULT_API, noPython: false, ...opts, now: () => now })
  const server: Server = createServer((req, res) =>
    handler(req, res, () => {
      res.statusCode = 418
      res.end('next')
    }),
  )
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/v2/`
  let sid = ''
  let sidName = 'SID'

  const finish = async (res: Response): Promise<Reply> => {
    const setCookie = res.headers.get('set-cookie')
    const m = setCookie && /^([A-Za-z0-9_]*SID[A-Za-z0-9_]*)=([^;]*)/.exec(setCookie)
    if (m) {
      sidName = m[1]!
      sid = m[2]!
    }
    const text = await res.text()
    return { status: res.status, text, headers: res.headers, json: <T>() => JSON.parse(text) as T }
  }
  const headers = (): Record<string, string> => (sid ? { Cookie: `${sidName}=${sid}` } : {})
  const qs = (params?: Record<string, string | number | boolean>) => new URLSearchParams(Object.entries(params ?? {}).map(([k, v]) => [k, String(v)]))

  const h: Harness = {
    world,
    base,
    cookie: () => (sid ? `${sidName}=${sid}` : ''),
    advance(ms) {
      now += ms
    },
    async get(path, params) {
      const q = qs(params).toString()
      return finish(await fetch(base + path + (q ? '?' + q : ''), { headers: headers() }))
    },
    async post(path, params) {
      return finish(
        await fetch(base + path, {
          method: 'POST',
          headers: { ...headers(), 'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8' },
          body: qs(params).toString(),
        }),
      )
    },
    async postForm(path, form) {
      return finish(await fetch(base + path, { method: 'POST', headers: headers(), body: form }))
    },
    login(user = 'admin', pass = 'adminadmin') {
      return h.post('auth/login', { username: user, password: pass })
    },
    dropCookie() {
      sid = ''
    },
    close() {
      return new Promise<void>((resolve) => server.close(() => resolve()))
    },
  }
  return h
}
