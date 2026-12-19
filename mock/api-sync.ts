/** sync/*, transfer/* and log/*: the polled endpoints and the global speed controls. */
import { mainResponse, peersResponse } from './diff'
import { badRequest, json, noContent, notFound, ok, text } from './http'
import type { LogLevel } from './log'
import { prefNum, prefStr } from './prefs'
import { action, reader, type Ctx, type Routes } from './route'
import { isRunning, resetTrackers } from './torrent'
import { API_SEED_MODE, API_SESSION_PAUSE } from './version'
import { mainSnapshot, peersSnapshot, transferInfoJson } from './views'

/** QString::toInt for transfer/setSpeedLimits: an integer, else 0. */
const toInt = (v: string): number => (/^\s*[+-]?\d+\s*$/.test(v) ? Number(v) : 0)

const LEVELS: [string, LogLevel][] = [
  ['normal', 1],
  ['info', 2],
  ['warning', 4],
  ['critical', 8],
]

/** A request's `rid` as qBittorrent reads it (QString::toInt): anything that is not an integer is 0, a full update. */
function ridOf(c: Ctx): number {
  const raw = (c.p.get('rid') ?? '').trim()
  return /^[+-]?\d{1,10}$/.test(raw) ? Number(raw) : 0
}

/** `last_known_id`: an integer, -1 (everything) otherwise. */
function lastKnownId(c: Ctx): number {
  const raw = (c.p.get('last_known_id') ?? '').trim()
  return /^[+-]?\d{1,15}$/.test(raw) ? Number(raw) : -1
}

export const syncRoutes: Routes = {
  'sync/maindata': reader((c) => {
    const rid = ridOf(c)
    const store = c.w.mainStore(c.sid)
    const snap = mainSnapshot(c.w)
    const prev = rid > 0 ? store.get(rid) : undefined
    return json(mainResponse(prev, snap, store.put(snap)))
  }),
  'sync/torrentPeers': reader((c) => {
    const hash = c.p.need('hash').trim().toLowerCase()
    const t = c.w.torrents.get(hash)
    if (!t) throw notFound()
    const store = c.w.peerStore(c.sid, hash)
    const rid = ridOf(c)
    const snap = peersSnapshot(c.w, t)
    const prev = rid > 0 ? store.get(rid) : undefined
    return json(peersResponse(prev, snap, store.put(snap)))
  }),

  'transfer/info': reader((c) => json(transferInfoJson(c.w))),
  'transfer/speedLimitsMode': reader((c) => text(c.w.altSpeed ? '1' : '0')),
  'transfer/toggleSpeedLimitsMode': action((c) => {
    c.w.altSpeed = !c.w.altSpeed
    return ok()
  }),
  // 4.6 has it too.
  'transfer/setSpeedLimitsMode': action((c) => {
    const mode = c.p.need('mode')
    if (mode !== '0' && mode !== '1') throw badRequest('Invalid mode')
    c.w.altSpeed = mode === '1'
    return ok()
  }),
  'transfer/downloadLimit': reader((c) => text(String(c.w.dlLimit()))),
  'transfer/uploadLimit': reader((c) => text(String(c.w.upLimit()))),
  'transfer/setDownloadLimit': action((c) => {
    // Sets the limit of the mode in force (normal or alternative), as qBittorrent does.
    c.w.prefs[c.w.altSpeed ? 'alt_dl_limit' : 'dl_limit'] = Math.max(0, Math.round(c.p.needNum('limit')))
    return ok()
  }),
  'transfer/setUploadLimit': action((c) => {
    c.w.prefs[c.w.altSpeed ? 'alt_up_limit' : 'up_limit'] = Math.max(0, Math.round(c.p.needNum('limit')))
    return ok()
  }),
  // 5.3: the four global limits at once (bytes/s, 0 = unlimited).
  'transfer/getSpeedLimits': reader(
    (c) =>
      json({
        up_limit: prefNum(c.w.prefs, 'up_limit', 0),
        dl_limit: prefNum(c.w.prefs, 'dl_limit', 0),
        alt_up_limit: prefNum(c.w.prefs, 'alt_up_limit', 0),
        alt_dl_limit: prefNum(c.w.prefs, 'alt_dl_limit', 0),
      }),
    { since: API_SEED_MODE },
  ),
  'transfer/setSpeedLimits': action(
    (c) => {
      const keys = ['up_limit', 'dl_limit', 'alt_up_limit', 'alt_dl_limit'] as const
      const missing = keys.filter((k) => !c.p.has(k))
      if (missing.length) throw badRequest(`Missing required parameters: ${missing.join(', ')}`)
      for (const k of keys) c.w.prefs[k] = Math.max(0, toInt(c.p.need(k)))
      return noContent()
    },
    { since: API_SEED_MODE },
  ),
  // 5.3: pausing the session stops every transfer and announce (torrents keep their own state) until it resumes.
  'transfer/pauseSession': action(
    (c) => {
      if (!c.w.sessionPaused) {
        c.w.sessionPaused = true
        for (const t of c.w.torrents.values()) {
          resetTrackers(t)
          t.live.clear()
          t.dlspeed = 0
          t.upspeed = 0
        }
      }
      return noContent()
    },
    { since: API_SESSION_PAUSE },
  ),
  'transfer/resumeSession': action(
    (c) => {
      if (c.w.sessionPaused) {
        c.w.sessionPaused = false
        for (const t of c.w.torrents.values()) if (isRunning(t)) for (const tr of t.trackers) tr.updatingUntil = c.now / 1000 + 1.5
      }
      return noContent()
    },
    { since: API_SESSION_PAUSE },
  ),
  'transfer/banPeers': action((c) => {
    const ips = c.p.list('peers', '|').map((p) => {
      const m = /^\[([^\]]+)\]:\d+$/.exec(p) ?? /^([^:]+):\d+$/.exec(p)
      return (m ? m[1]! : p).toLowerCase()
    })
    const list = new Set(prefStr(c.w.prefs, 'banned_IPs').split('\n').filter(Boolean))
    for (const ip of ips) {
      if (c.w.banned.has(ip)) continue
      c.w.banned.add(ip)
      list.add(ip)
      c.w.logs.addPeer(ip, false, 'Manually banned', c.now)
    }
    c.w.prefs.banned_IPs = [...list].join('\n')
    return ok()
  }),

  'log/main': reader((c) => {
    const last = lastKnownId(c)
    // Each level is shown unless its flag says false (anything unreadable counts as true).
    const shown = (k: string) => c.p.get(k)?.trim().toLowerCase() !== 'false'
    const allowed = new Set(LEVELS.filter(([k]) => shown(k)).map(([, v]) => v))
    return json(c.w.logs.main.since(last).filter((e) => allowed.has(e.type)))
  }),
  'log/peers': reader((c) => json(c.w.logs.peers.since(lastKnownId(c)))),
}
