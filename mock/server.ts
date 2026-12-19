/**
 * An in-process simulation of qBittorrent's Web API v2 for `pnpm dev:mock` (mounted by vite.config.ts as Connect
 * middleware). It answers every /api/v2/* path the way qBittorrent 5.0 does — SID cookie sessions, bans after failed
 * logins, rid-based sync, status codes — and passes everything else on with next().
 *
 * Environment: QBT_MOCK_API picks the version (see version.ts): 2.11.2 = 5.0 (default), 2.11.4 = 5.1 (web seed
 * editing, setTags, cookies), 2.9.3 = 4.6 (pause/resume, paused* states, fewer torrent fields), 2.8.19 = 4.5 without
 * the tracker map. QBT_MOCK_NO_PYTHON=1 makes search answer 409 as without Python. Login: admin / adminadmin (5 wrong
 * tries ban the address for web_ui_ban_duration: 60 s here). Sync state is kept per session, as qBittorrent does. The
 * world starts fresh on every dev-server start and evolves with the wall clock (restart it to load mock changes).
 *
 * Handy states to reach from the UI: turning UPnP off shows "firewalled"; a search pattern containing "zzz" finds
 * nothing; app/shutdown makes the server unreachable for 30 s; the "Media\Blender Studio" RSS feed always fails.
 */
import { randomBytes } from 'node:crypto'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { appRoutes } from './api-app'
import { syncRoutes } from './api-sync'
import { torrentActionRoutes } from './api-actions'
import { categoryRoutes } from './api-categories'
import { torrentReadRoutes } from './api-torrents'
import { HttpError, ok, parseRequest, send, text, type ParsedRequest, type Reply } from './http'
import { prefBool, prefNum, prefStr } from './prefs'
import type { Routes } from './route'
import { rssRoutes } from './rss'
import { searchRoutes } from './search'
import { World, type MockOptions } from './state'
import { compareVersions } from './version'

export type { MockOptions } from './state'

type Handler = (req: IncomingMessage, res: ServerResponse, next: () => void) => void

const PREFIX = '/api/v2/'
/** Request bodies above this answer 413 (several .torrent files fit easily). */
const BODY_LIMIT = 128 * 1024 * 1024

const ROUTES: Routes = { ...appRoutes, ...torrentReadRoutes, ...torrentActionRoutes, ...categoryRoutes, ...syncRoutes, ...rssRoutes, ...searchRoutes }

const isLoopback = (ip: string): boolean => ip === '::1' || ip.startsWith('127.') || ip === '::ffff:127.0.0.1'

const cookie = (sid: string, expire = false): string => `SID=${sid}; HttpOnly; path=/; SameSite=Strict${expire ? '; Max-Age=0' : ''}`

/** A valid session (sliding timeout), or local access with "bypass authentication for localhost". */
function signedIn(w: World, r: ParsedRequest, now: number): boolean {
  if (prefBool(w.prefs, 'bypass_local_auth') && isLoopback(r.remote)) return true
  const sid = r.cookies.SID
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

/** Forgets expired sessions, so logging in over and over (tests, reloads) does not pile them up. */
function pruneSessions(w: World, now: number): void {
  const timeout = prefNum(w.prefs, 'web_ui_session_timeout', 3600) * 1000
  for (const [sid, last] of w.sessions) if (timeout > 0 && now - last > timeout) w.sessions.delete(sid)
  if (w.sessions.size < MAX_SESSIONS) return
  const byAge = [...w.sessions].sort((a, b) => a[1] - b[1])
  for (const [sid] of byAge.slice(0, w.sessions.size - MAX_SESSIONS + 1)) w.sessions.delete(sid)
}

function login(w: World, r: ParsedRequest, now: number): Reply {
  if (r.method !== 'POST') throw new HttpError(405, 'Method Not Allowed')
  const ip = r.remote
  const record = w.authFailures.get(ip)
  if (record && record.bannedUntil > now) throw new HttpError(403, 'Your IP address has been banned after too many failed authentication attempts.')
  const user = r.params.get('username') ?? ''
  const pass = r.params.get('password') ?? ''
  if (user === prefStr(w.prefs, 'web_ui_username', 'admin') && pass === w.password) {
    w.authFailures.delete(ip)
    pruneSessions(w, now)
    const sid = randomBytes(24).toString('base64url').slice(0, 32)
    w.sessions.set(sid, now)
    return { ...text('Ok.'), headers: { 'Set-Cookie': cookie(sid) } }
  }
  const max = prefNum(w.prefs, 'web_ui_max_auth_fail_count', 5)
  const count = (record?.count ?? 0) + 1
  const banned = max > 0 && count >= max
  w.authFailures.set(ip, { count: banned ? 0 : count, bannedUntil: banned ? now + prefNum(w.prefs, 'web_ui_ban_duration', 3600) * 1000 : 0 })
  w.log(4, `WebAPI login failure. Reason: invalid credentials, attempt count: ${count}, IP: ${ip}, username: ${user}`, now)
  if (banned) w.log(4, `WebAPI login failure. Reason: IP has been banned, IP: ${ip}, username: ${user}`, now)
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
  if (r.path === 'auth/logout') {
    if (r.method !== 'POST') throw new HttpError(405, 'Method Not Allowed')
    if (r.cookies.SID) w.sessions.delete(r.cookies.SID)
    return send(res, { ...ok(), headers: { 'Set-Cookie': cookie('', true) } })
  }
  const route = ROUTES[r.path]
  const api = w.profile.api
  if (!route || (route.since && compareVersions(api, route.since) < 0) || (route.until && compareVersions(api, route.until) >= 0)) {
    throw new HttpError(404, 'Not Found')
  }
  if (route.post && r.method !== 'POST') throw new HttpError(405, 'Method Not Allowed')
  w.tick(now)
  send(res, route.run({ w, p: r.params, files: r.files, now, sid: r.cookies.SID ?? '' }))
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
