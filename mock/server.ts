/**
 * An in-process simulation of qBittorrent's Web API v2 for `pnpm dev:mock` (mounted by vite.config.ts as Connect
 * middleware). It answers every /api/v2/* path the way qBittorrent 5.3 does — cookie sessions, bans after failed
 * logins, rid-based sync, status codes (204 for answers without data) — and passes everything else on with next().
 *
 * Environment: QBT_MOCK_API picks the version (see version.ts): 2.16.2 = 5.3 (default), 2.15.1 = 5.2, 2.11.4 = 5.1,
 * 2.11.2 = 5.0, 2.9.3 = 4.6 (pause/resume, paused* states, fewer torrent fields), 2.8.19 = 4.5 without the tracker
 * map. QBT_MOCK_NO_PYTHON=1 makes search answer 409 as without Python. Login: admin / adminadmin (5 wrong tries ban
 * the address for web_ui_ban_duration: 60 s here). Sync state is kept per session, as qBittorrent does. The world
 * starts fresh on every dev-server start and evolves with the wall clock (restart it to load mock changes).
 *
 * Handy states to reach from the UI: turning UPnP off shows "firewalled"; a search pattern containing "zzz" finds
 * nothing; app/shutdown makes the server unreachable for 30 s; the "Media\Blender Studio" RSS feed always fails;
 * transfer/pauseSession (5.3) pauses every transfer.
 */
import { randomBytes } from 'node:crypto'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { appRoutes } from './api-app'
import { syncRoutes } from './api-sync'
import { torrentActionRoutes } from './api-actions'
import { categoryRoutes } from './api-categories'
import { torrentReadRoutes } from './api-torrents'
import { HttpError, noContent, ok, parseRequest, send, text, type ParsedRequest, type Reply } from './http'
import { prefBool, prefNum, prefStr } from './prefs'
import type { Routes } from './route'
import { rssRoutes } from './rss'
import { searchRoutes } from './search'
import { World, type MockOptions } from './state'
import { API_ADD_RESULT, API_SEED_MODE, atLeast, compareVersions } from './version'

export type { MockOptions } from './state'

type Handler = (req: IncomingMessage, res: ServerResponse, next: () => void) => void

const PREFIX = '/api/v2/'
/** Request bodies above this answer 413 (several .torrent files fit easily). */
const BODY_LIMIT = 128 * 1024 * 1024

const ROUTES: Routes = { ...appRoutes, ...torrentReadRoutes, ...torrentActionRoutes, ...categoryRoutes, ...syncRoutes, ...rssRoutes, ...searchRoutes }

/** API scopes ("torrents" of "torrents/info"): an unknown action in one of them is "Endpoint does not exist" (2.14+). */
const SCOPES = new Set(['auth', ...Object.keys(ROUTES).map((path) => path.split('/')[0]!)])

const isLoopback = (ip: string): boolean => ip === '::1' || ip.startsWith('127.') || ip === '::ffff:127.0.0.1'

/** The session cookie's name: SID, and since Web API 2.14 QBT_SID_<WebUI port>. */
export function cookieName(w: World): string {
  return atLeast(w.profile, API_ADD_RESULT) ? `QBT_SID_${prefNum(w.prefs, 'web_ui_port', 8080)}` : 'SID'
}

const cookie = (w: World, sid: string, expire = false): string => `${cookieName(w)}=${sid}; HttpOnly; path=/; SameSite=Strict${expire ? '; Max-Age=0' : ''}`

/** A valid session (sliding timeout), or local access with "bypass authentication for localhost". */
function signedIn(w: World, r: ParsedRequest, now: number): boolean {
  if (prefBool(w.prefs, 'bypass_local_auth') && isLoopback(r.remote)) return true
  const sid = r.cookies[cookieName(w)]
  const last = sid ? w.sessions.get(sid) : undefined
  if (!sid || last === undefined) return false
  const timeout = prefNum(w.prefs, 'web_ui_session_timeout', 3600) * 1000
  if (timeout > 0 && now - last > timeout) {
    w.sessions.delete(sid)
    return false
  }
  w.sessions.set(sid, now)
  return true
}

/** Sessions kept at most; beyond that the least recently used go (an expired one goes anyway). */
const MAX_SESSIONS = 256

/**
 * Forgets expired sessions, then makes room for one more: at most web_ui_sessions_count_limit sessions (5.3; the least
 * recently used go), and never more than MAX_SESSIONS so logging in over and over (tests, reloads) does not pile up.
 */
function pruneSessions(w: World, now: number): void {
  const timeout = prefNum(w.prefs, 'web_ui_session_timeout', 3600) * 1000
  for (const [sid, last] of w.sessions) if (timeout > 0 && now - last > timeout) w.sessions.delete(sid)
  const limit = atLeast(w.profile, API_SEED_MODE) ? prefNum(w.prefs, 'web_ui_sessions_count_limit', 15) : 0
  const max = limit > 0 ? Math.min(limit, MAX_SESSIONS) : MAX_SESSIONS
  if (w.sessions.size < max) return
  const byAge = [...w.sessions].sort((a, b) => a[1] - b[1])
  for (const [sid] of byAge.slice(0, w.sessions.size - max + 1)) w.sessions.delete(sid)
}

/**
 * auth/login. Already signed in (or no authentication needed): success without looking at the credentials. Then a
 * banned address gets 403, right credentials a new session; before Web API 2.14 the answer is "Ok." / "Fails." (200),
 * since then an empty 204 / 401.
 */
function login(w: World, r: ParsedRequest, now: number): Reply {
  if (r.method !== 'POST') throw new HttpError(405, 'Method Not Allowed')
  const modern = atLeast(w.profile, API_ADD_RESULT)
  const success = (): Reply => (modern ? noContent() : text('Ok.'))
  if (signedIn(w, r, now)) return success()
  const ip = r.remote
  const user = r.params.get('username') ?? ''
  const pass = r.params.get('password') ?? ''
  const record = w.authFailures.get(ip)
  if (record && record.bannedUntil > now) {
    w.log(4, `WebAPI login failure. Reason: IP has been banned, IP: ${ip}, username: ${user}`, now)
    throw new HttpError(403, 'Your IP address has been banned after too many failed authentication attempts.')
  }
  if (user === prefStr(w.prefs, 'web_ui_username', 'admin') && pass === w.password) {
    w.authFailures.delete(ip)
    pruneSessions(w, now)
    const sid = randomBytes(24).toString('base64url').slice(0, 32)
    w.sessions.set(sid, now)
    if (modern) w.log(1, `WebAPI login success. IP: ${ip}`, now)
    return { ...success(), headers: { 'Set-Cookie': cookie(w, sid) } }
  }
  const max = prefNum(w.prefs, 'web_ui_max_auth_fail_count', 5)
  const count = (record?.count ?? 0) + 1
  const banned = max > 0 && count >= max
  if (max > 0) w.authFailures.set(ip, { count: banned ? 0 : count, bannedUntil: banned ? now + prefNum(w.prefs, 'web_ui_ban_duration', 3600) * 1000 : 0 })
  w.log(4, `WebAPI login failure. Reason: invalid credentials, attempt count: ${count}, IP: ${ip}, username: ${user}`, now)
  if (modern) throw new HttpError(401, 'Unauthorized')
  return text('Fails.')
}

async function handle(w: World, req: IncomingMessage, res: ServerResponse, url: URL): Promise<void> {
  if (w.now() < w.downUntil) {
    // Shut down: nobody answers (the client sees a network error).
    res.destroy()
    return
  }
  const r = await parseRequest(req, url, BODY_LIMIT)
  // Read the clock after the body has arrived: other requests may have moved the world on meanwhile, and what this
  // one does (log lines, announce times) must not land before that.
  const now = w.now()
  if (r.method !== 'GET' && r.method !== 'POST') throw new HttpError(405, 'Method Not Allowed')
  if (r.path === 'auth/login') return send(res, login(w, r, now))
  if (!signedIn(w, r, now)) throw new HttpError(403, 'Forbidden')
  const sid = r.cookies[cookieName(w)] ?? ''
  if (r.path === 'auth/logout') {
    if (r.method !== 'POST') throw new HttpError(405, 'Method Not Allowed')
    if (sid) w.sessions.delete(sid)
    return send(res, { ...ok(), headers: { 'Set-Cookie': cookie(w, '', true) } })
  }
  const route = ROUTES[r.path]
  const api = w.profile.api
  if (!route || (route.since && compareVersions(api, route.since) < 0) || (route.until && compareVersions(api, route.until) >= 0)) {
    const knownScope = SCOPES.has(r.path.split('/')[0]!) && r.path.includes('/')
    throw new HttpError(404, knownScope && atLeast(w.profile, API_ADD_RESULT) ? 'Endpoint does not exist' : 'Not Found')
  }
  if (route.post && r.method !== 'POST') throw new HttpError(405, 'Method Not Allowed')
  w.tick(now)
  send(res, route.run({ w, p: r.params, files: r.files, now, sid }))
}

/** The handler together with the world it serves (tests inspect it). */
export function createMockServer(opts?: MockOptions): { handler: Handler; world: World } {
  const world = new World(opts)
  const handler: Handler = (req, res, next) => {
    const url = new URL(req.url ?? '/', 'http://mock.invalid')
    if (!url.pathname.startsWith(PREFIX)) return next()
    handle(world, req, res, url).catch((e: unknown) => {
      if (res.headersSent || res.destroyed) return
      if (e instanceof HttpError) {
        send(res, { ...text(e.message, e.status), headers: e.status === 405 ? { Allow: 'GET, POST' } : undefined })
      } else {
        console.error('[qbt mock]', e)
        send(res, text('Internal Server Error', 500))
      }
    })
  }
  return { handler, world }
}

export function createMockHandler(opts?: MockOptions): Handler {
  return createMockServer(opts).handler
}
