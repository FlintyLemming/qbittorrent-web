import type { Tracker } from '~/api/types'
import type { DictKey } from '~/i18n'
import type { SortState } from '~/ui/DataTable'

/** qBittorrent lists DHT, PeX and LSD as pseudo trackers named "** [DHT] **": they cannot be edited or removed. */
const SPECIAL = /^\*\* \[(.+)\] \*\*$/

export const isSpecialTracker = (url: string): boolean => SPECIAL.test(url)

/** "** [DHT] **" → "DHT"; a real URL is returned as is. */
export const trackerLabel = (url: string): string => SPECIAL.exec(url)?.[1] ?? url

export type Tone = 'ok' | 'bad' | 'busy' | 'off'

/**
 * Status 0 disabled (DHT / PeX / LSD rows), 1 not contacted yet, 2 working, 3 updating (until Web API 2.13), 4 not
 * working, 5 tracker error, 6 unreachable. From 2.13 "updating" is the separate `updating` flag (status 3 is gone).
 * Anything newer reads as unknown. Wording as qBittorrent's (TrackerListWidget).
 */
const STATUS: Record<number, { key: DictKey; tone: Tone }> = {
  0: { key: 'common.disabled', tone: 'off' },
  1: { key: 'details.tr.st_not_contacted', tone: 'off' },
  2: { key: 'details.tr.st_working', tone: 'ok' },
  3: { key: 'details.tr.st_updating', tone: 'busy' },
  4: { key: 'details.tr.st_not_working', tone: 'bad' },
  5: { key: 'details.tr.st_error', tone: 'bad' },
  6: { key: 'details.tr.st_unreachable', tone: 'bad' },
}

export const trackerStatus = (status: number, updating = false): { key: DictKey; tone: Tone } =>
  updating ? STATUS[3]! : (STATUS[status] ?? { key: 'common.unknown', tone: 'off' })

/** The tier as shown: none for the pseudo trackers (their tier is "" or -1). */
export function tierText(tier: number | string): string {
  const n = typeof tier === 'number' ? tier : tier === '' ? NaN : Number(tier)
  return Number.isFinite(n) && n >= 0 ? String(n) : ''
}

/** A tracker as torrents/trackers sends it; Web API 2.13 added `updating` (and next / min announce, endpoints). */
export type TrackerEntry = Tracker & { updating?: boolean }
type Endpoint = NonNullable<Tracker['endpoints']>[number]

/**
 * One row of the trackers table: a tracker, or (Web API 2.13+) one of its announce endpoints (an address of the tracker
 * for a local interface, per BitTorrent version), shown under it as the official WebUI does.
 */
export interface TrackerRow {
  /** The tracker's URL, or for an endpoint "endpoint|<tracker URL>|<name>|<bt version>". */
  key: string
  /** The tracker's URL (an endpoint's: that of its tracker). */
  url: string
  /** An endpoint row: its name ("203.0.113.7:443") and BitTorrent version. */
  endpoint?: string
  btVersion?: number
  tier: number | string
  status: number
  updating: boolean
  num_peers: number
  num_seeds: number
  num_leeches: number
  num_downloaded: number
  msg: string
  /** Seconds since the epoch (Web API 2.13+). */
  next_announce?: number
  min_announce?: number
  /** A tracker row: how many endpoints it has. */
  endpoints: number
}

export const endpointKey = (url: string, ep: Pick<Endpoint, 'name' | 'bt_version'>): string => `endpoint|${url}|${ep.name}|${ep.bt_version ?? 1}`

/** The endpoints of a tracker in a stable order (the server's comes from a hash table and may change between answers). */
const sortedEndpoints = (tr: TrackerEntry): Endpoint[] =>
  [...(tr.endpoints ?? [])].sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }) || (a.bt_version ?? 1) - (b.bt_version ?? 1))

/** Every row the trackers table can show, keyed: the trackers and, under each, its endpoints. */
export function trackerRows(list: readonly TrackerEntry[]): Record<string, TrackerRow> {
  const out: Record<string, TrackerRow> = {}
  for (const tr of list) {
    out[tr.url] = {
      key: tr.url,
      url: tr.url,
      tier: tr.tier,
      status: tr.status,
      updating: !!tr.updating,
      num_peers: tr.num_peers,
      num_seeds: tr.num_seeds,
      num_leeches: tr.num_leeches,
      num_downloaded: tr.num_downloaded,
      msg: tr.msg ?? '',
      next_announce: tr.next_announce,
      min_announce: tr.min_announce,
      endpoints: tr.endpoints?.length ?? 0,
    }
    for (const ep of tr.endpoints ?? []) {
      const key = endpointKey(tr.url, ep)
      out[key] = {
        key,
        url: tr.url,
        endpoint: ep.name,
        btVersion: ep.bt_version ?? 1,
        tier: '',
        status: ep.status,
        updating: !!ep.updating,
        num_peers: ep.num_peers,
        num_seeds: ep.num_seeds,
        num_leeches: ep.num_leeches,
        num_downloaded: ep.num_downloaded,
        msg: ep.msg ?? '',
        next_announce: ep.next_announce,
        min_announce: ep.min_announce,
        endpoints: 0,
      }
    }
  }
  return out
}

/**
 * Seconds until `next` (seconds since the epoch) from `now`; null when there is no announce ahead (none sent, a time
 * in the past: a stopped torrent, a tracker not contacted yet).
 */
export function announceIn(next: number | undefined, now: number): number | null {
  if (next === undefined || !Number.isFinite(next) || next <= 0) return null
  const s = Math.round(next - now)
  return s > 0 ? s : null
}

type TrackerCol = 'tier' | 'url' | 'status' | 'peers' | 'seeds' | 'leeches' | 'downloaded' | 'msg' | 'next'
export const TRACKER_COLS: readonly TrackerCol[] = ['tier', 'url', 'status', 'peers', 'seeds', 'leeches', 'downloaded', 'msg', 'next']

const numTier = (tr: Tracker): number => {
  const s = tierText(tr.tier)
  return s === '' ? -1 : Number(s)
}

const value = (tr: TrackerEntry, col: TrackerCol): number | string => {
  switch (col) {
    case 'tier': return numTier(tr)
    case 'url': return tr.url
    case 'status': return tr.updating ? 3 : tr.status
    case 'peers': return tr.num_peers
    case 'seeds': return tr.num_seeds
    case 'leeches': return tr.num_leeches
    case 'downloaded': return tr.num_downloaded
    case 'msg': return tr.msg
    case 'next': return tr.next_announce ?? -1
  }
}

const cmp = (a: number | string, b: number | string): number =>
  typeof a === 'number' && typeof b === 'number' ? a - b : String(a).localeCompare(String(b), undefined, { numeric: true, sensitivity: 'base' })

/**
 * The trackers in display order: DHT / PeX / LSD always first (as the server sends them), then by the sort column, or
 * in the server's order (by tier) when there is none. Ties keep the server's order.
 */
export function sortTrackers<T extends TrackerEntry>(list: readonly T[], sort?: SortState): T[] {
  const col = sort && (TRACKER_COLS as readonly string[]).includes(sort.col) ? (sort.col as TrackerCol) : null
  const dir = sort?.desc ? -1 : 1
  return list
    .map((tr, i) => ({ tr, i, special: isSpecialTracker(tr.url) }))
    .sort((a, b) => {
      if (a.special !== b.special) return a.special ? -1 : 1
      if (a.special || !col) return a.i - b.i
      return cmp(value(a.tr, col), value(b.tr, col)) * dir || a.i - b.i
    })
    .map((x) => x.tr)
}

/** The row keys in display order: the sorted trackers, each followed by its endpoints when it is open. */
export function trackerOrder(list: readonly TrackerEntry[], sort: SortState | undefined, open: (url: string) => boolean): string[] {
  const out: string[] = []
  for (const tr of sortTrackers(list, sort)) {
    out.push(tr.url)
    if (tr.endpoints?.length && open(tr.url)) for (const ep of sortedEndpoints(tr)) out.push(endpointKey(tr.url, ep))
  }
  return out
}

/**
 * What an edit of a tracker sends: the new URL only when it changed, the tier (when it can be set: Web API 2.13+) only
 * when it changed; null when nothing did.
 */
export function trackerChange(
  url: string,
  tier: number | string,
  next: { url: string; tier?: number },
): { newUrl?: string; tier?: number } | null {
  const change: { newUrl?: string; tier?: number } = {}
  const newUrl = next.url.trim()
  if (newUrl !== url) change.newUrl = newUrl
  const cur = tierText(tier)
  if (next.tier !== undefined && String(next.tier) !== cur) change.tier = next.tier
  return change.newUrl === undefined && change.tier === undefined ? null : change
}

/** A tier as typed: a whole number 0–255 (what the server takes), or null. */
export function parseTier(text: string): number | null {
  const s = text.trim()
  if (!/^\d{1,3}$/.test(s)) return null
  const n = Number(s)
  return n <= 255 ? n : null
}

/**
 * Parses URLs typed one per line (blank lines ignored, duplicates dropped): `urls` are those with an allowed scheme,
 * `bad` the lines that are not.
 */
export function parseUrlList(text: string, schemes: readonly string[]): { urls: string[]; bad: string[] } {
  const urls: string[] = []
  const bad: string[] = []
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim()
    if (!line) continue
    if (isUrl(line, schemes)) {
      if (!urls.includes(line)) urls.push(line)
    } else bad.push(line)
  }
  return { urls, bad }
}

/** Is `s` an absolute URL with one of `schemes` ("http", "udp"…) and a host? */
export function isUrl(s: string, schemes: readonly string[]): boolean {
  try {
    const u = new URL(s.trim())
    return schemes.includes(u.protocol.replace(/:$/, '').toLowerCase()) && !!u.host
  } catch {
    return false
  }
}

export const TRACKER_SCHEMES = ['http', 'https', 'udp', 'ws', 'wss'] as const
export const WEBSEED_SCHEMES = ['http', 'https'] as const
