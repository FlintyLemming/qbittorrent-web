/**
 * Which qBittorrent the mock pretends to be. 5.0 (Web API 2.11.2) by default; QBT_MOCK_API picks another:
 * - 2.11.3 / 2.11.4: 5.1 — adds web seed editing, torrents/setTags and app/cookies.
 * - 2.9.3: 4.6 — torrents are paused/resumed (not stopped/started), states say paused*, the add-stopped preference is
 *   start_paused_enabled, and torrents/info lacks the 5.0 fields (popularity, private, has_metadata, comment,
 *   reannounce, root_path).
 * - below 2.9 (e.g. 2.8.19): like 4.6, and maindata also leaves out the tracker map so the client's per-torrent
 *   fallback can be seen (real 4.5 already had it; nothing the client supports lacks it).
 */

export interface ApiProfile {
  /** Web API version ("2.11.2"). */
  api: string
  /** Application version ("v5.0.3"). */
  app: string
  /** Before 5.0: pause/resume, paused* states, start_paused_enabled. */
  legacy: boolean
  /** sync/maindata carries `trackers` (url → hashes). */
  trackerMap: boolean
}

export const DEFAULT_API = '2.11.2'

export function compareVersions(a: string, b: string): number {
  const pa = a.split('.').map(Number)
  const pb = b.split('.').map(Number)
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const d = (pa[i] ?? 0) - (pb[i] ?? 0)
    if (d !== 0) return d < 0 ? -1 : 1
  }
  return 0
}

/** The release that shipped a Web API version, roughly. */
function appFor(api: string): string {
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
