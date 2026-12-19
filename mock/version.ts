/**
 * Which qBittorrent the mock pretends to be. 5.3.0 (Web API 2.16.2) by default; QBT_MOCK_API picks another:
 * - 2.15.1: 5.2 — 204 for empty answers, JSON torrents/add, 401 logins, trackers with endpoints, I2P peers, peer host
 *   names, subcategories always on, share limit actions; no share limit modes, sessions limit or session pause yet.
 * - 2.11.3 / 2.11.4: 5.1 — adds web seed editing, torrents/setTags and app/cookies to 5.0.
 * - 2.11.2: 5.0 — "Ok."/"Fails." answers, tracker status 3 = updating, editTracker with origUrl.
 * - 2.9.3: 4.6 — torrents are paused/resumed (not stopped/started), states say paused*, the add-stopped preference is
 *   start_paused_enabled, and torrents/info lacks the 5.0 fields (popularity, private, has_metadata, comment,
 *   reannounce, root_path).
 * - below 2.9 (e.g. 2.8.19): like 4.6, and maindata also leaves out the tracker map so the client's per-torrent
 *   fallback can be seen (real 4.5 already had it; nothing the client supports lacks it).
 * Versions in between (development builds) get each change from the Web API version that introduced it
 * (WebAPI_Changelog.md); the constants below name those versions.
 */

export interface ApiProfile {
  /** Web API version ("2.16.2"). */
  api: string
  /** Application version ("v5.3.0"). */
  app: string
  /** Before 5.0: pause/resume, paused* states, start_paused_enabled. */
  legacy: boolean
  /** sync/maindata carries `trackers` (url → hashes). */
  trackerMap: boolean
}

export const DEFAULT_API = '2.16.2'

/** qBittorrent 5.0.x, for tests of the 5.0 behaviour. */
export const API_5_0 = '2.11.2'

export function compareVersions(a: string, b: string): number {
  const pa = a.split('.').map(Number)
  const pb = b.split('.').map(Number)
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const d = (pa[i] ?? 0) - (pb[i] ?? 0)
    if (d !== 0) return d < 0 ? -1 : 1
  }
  return 0
}

/** The release that shipped a Web API version, roughly (5.2.x is 2.15.1, 5.3.0 is 2.16.2). */
function appFor(api: string): string {
  if (compareVersions(api, '2.16.0') >= 0) return 'v5.3.0'
  if (compareVersions(api, '2.11.5') >= 0) return 'v5.2.4'
  if (compareVersions(api, '2.11.3') >= 0) return 'v5.1.2'
  if (compareVersions(api, '2.11.0') >= 0) return 'v5.0.3'
  if (compareVersions(api, '2.9.3') >= 0) return 'v4.6.7'
  if (compareVersions(api, '2.9.0') >= 0) return 'v4.6.0'
  if (compareVersions(api, '2.8.19') >= 0) return 'v4.5.5'
  return 'v4.4.5'
}

export function profileFor(api: string | undefined): ApiProfile {
  const v = api && /^\d+(\.\d+){1,2}$/.test(api.trim()) ? api.trim() : DEFAULT_API
  const modern = compareVersions(v, '2.11.0') >= 0
  return { api: v, app: appFor(v), legacy: !modern, trackerMap: compareVersions(v, '2.9.0') >= 0 }
}

export const atLeast = (p: ApiProfile, v: string): boolean => compareVersions(p.api, v) >= 0

/** First Web API version of qBittorrent 5.1 features (web seed editing, setTags, cookies). */
export const API_5_1 = '2.11.3'
/** setPreferences: `max_ratio_enabled: false` wins over `max_ratio`, and `max_ratio` alone sets the limit. */
export const API_PREFS_SHARE_RULE = '2.11.6'
/** maindata torrents carry has_tracker_warning / has_tracker_error / has_other_announce_error. */
export const API_ANNOUNCE_FLAGS = '2.11.7'
/** Answers without data are 204 No Content (some endpoints keep their empty 200). */
export const API_NO_CONTENT = '2.11.8'
/** Categories say download_path: null instead of leaving it out. */
export const API_CATEGORY_NULL_PATH = '2.11.10'
/** torrents/setShareLimits needs shareLimitAction; torrents carry share_limit_action. */
export const API_SHARE_ACTION = '2.12.0'
/** torrents/setComment. */
export const API_SET_COMMENT = '2.12.1'
/** Trackers: endpoints, next/min announce, `updating` instead of status 3, statuses 5 and 6; editTracker takes url + tier; I2P peers. */
export const API_TRACKER_ENDPOINTS = '2.13.0'
/** auth/login answers 204 / 401; torrents/add answers JSON counts (202 pending, 409 nothing added); QBT_SID_<port> cookie. */
export const API_ADD_RESULT = '2.14.0'
/** No use_subcategories (subcategories are always on). */
export const API_ALWAYS_SUBCATEGORIES = '2.15.0'
/** Peers carry host_name (and null country fields when countries are not resolved); editCategory answers 404 for an unknown one. */
export const API_PEER_HOST_NAMES = '2.15.1'
/** torrents/setShareLimits needs shareLimitsMode; torrents carry share_limits_mode. */
export const API_SHARE_MODE = '2.15.3'
/** torrents/add takes seedMode (no skip_checking); WebUI sessions count limit; transfer/getSpeedLimits, setSpeedLimits. */
export const API_SEED_MODE = '2.16.0'
/** Category share limits; transfer/pauseSession, resumeSession and server_state.session_state. */
export const API_SESSION_PAUSE = '2.16.2'
