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
 * Status 0 disabled, 1 not contacted yet, 2 working, 3 updating, 4 not working; Web API 2.13 (qBittorrent 5.2) splits
 * "not working" into 4, 5 tracker error and 6 unreachable. Anything newer reads as unknown.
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

export const trackerStatus = (status: number): { key: DictKey; tone: Tone } => STATUS[status] ?? { key: 'common.unknown', tone: 'off' }

/** The tier as shown: none for the pseudo trackers (their tier is "" or -1). */
export function tierText(tier: number | string): string {
  const n = typeof tier === 'number' ? tier : tier === '' ? NaN : Number(tier)
  return Number.isFinite(n) && n >= 0 ? String(n) : ''
}

type TrackerCol = 'tier' | 'url' | 'status' | 'peers' | 'seeds' | 'leeches' | 'downloaded' | 'msg'
export const TRACKER_COLS: readonly TrackerCol[] = ['tier', 'url', 'status', 'peers', 'seeds', 'leeches', 'downloaded', 'msg']

const numTier = (tr: Tracker): number => {
  const s = tierText(tr.tier)
  return s === '' ? -1 : Number(s)
}

const value = (tr: Tracker, col: TrackerCol): number | string => {
  switch (col) {
    case 'tier': return numTier(tr)
    case 'url': return tr.url
    case 'status': return tr.status
    case 'peers': return tr.num_peers
    case 'seeds': return tr.num_seeds
    case 'leeches': return tr.num_leeches
    case 'downloaded': return tr.num_downloaded
    case 'msg': return tr.msg
  }
}

const cmp = (a: number | string, b: number | string): number =>
  typeof a === 'number' && typeof b === 'number' ? a - b : String(a).localeCompare(String(b), undefined, { numeric: true, sensitivity: 'base' })

/**
 * The trackers in display order: DHT / PeX / LSD always first (as the server sends them), then by the sort column, or
 * in the server's order (by tier) when there is none. Ties keep the server's order.
 */
export function sortTrackers(list: readonly Tracker[], sort?: SortState): Tracker[] {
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
