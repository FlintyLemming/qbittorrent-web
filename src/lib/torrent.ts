import type { Torrent, TorrentState } from '~/api/types'

/**
 * How a torrent state reads in the UI: `phase` picks colour and icon, `key` the i18n label ("state.<key>").
 * Matches qBittorrent's own WebUI wording.
 */
export type Phase = 'downloading' | 'seeding' | 'stopped' | 'queued' | 'stalled' | 'checking' | 'error' | 'moving' | 'metadata'

export type StateKey =
  | 'downloading'
  | 'forced_dl'
  | 'metadata'
  | 'forced_meta'
  | 'stalled_dl'
  | 'queued_dl'
  | 'stopped_dl'
  | 'checking'
  | 'checking_resume'
  | 'allocating'
  | 'seeding'
  | 'forced_up'
  | 'stalled_up'
  | 'queued_up'
  | 'stopped_up'
  | 'moving'
  | 'missing_files'
  | 'error'
  | 'unknown'

const STATES: Record<TorrentState, { phase: Phase; key: StateKey }> = {
  downloading: { phase: 'downloading', key: 'downloading' },
  forcedDL: { phase: 'downloading', key: 'forced_dl' },
  metaDL: { phase: 'metadata', key: 'metadata' },
  forcedMetaDL: { phase: 'metadata', key: 'forced_meta' },
  stalledDL: { phase: 'stalled', key: 'stalled_dl' },
  queuedDL: { phase: 'queued', key: 'queued_dl' },
  stoppedDL: { phase: 'stopped', key: 'stopped_dl' },
  checkingDL: { phase: 'checking', key: 'checking' },
  checkingUP: { phase: 'checking', key: 'checking' },
  checkingResumeData: { phase: 'checking', key: 'checking_resume' },
  allocating: { phase: 'checking', key: 'allocating' },
  uploading: { phase: 'seeding', key: 'seeding' },
  forcedUP: { phase: 'seeding', key: 'forced_up' },
  stalledUP: { phase: 'seeding', key: 'stalled_up' },
  queuedUP: { phase: 'queued', key: 'queued_up' },
  stoppedUP: { phase: 'stopped', key: 'stopped_up' },
  moving: { phase: 'moving', key: 'moving' },
  missingFiles: { phase: 'error', key: 'missing_files' },
  error: { phase: 'error', key: 'error' },
  unknown: { phase: 'error', key: 'unknown' },
}

/** Pre-5.0 names for the stopped states. */
const LEGACY: Record<string, TorrentState> = { pausedDL: 'stoppedDL', pausedUP: 'stoppedUP' }

/** Any state string from the server → a TorrentState (paused → stopped; anything unknown → 'unknown'). */
export function normalizeState(s: string | undefined): TorrentState {
  if (!s) return 'unknown'
  const v = LEGACY[s] ?? s
  return v in STATES ? (v as TorrentState) : 'unknown'
}

export const stateInfo = (s: TorrentState): { phase: Phase; key: StateKey } => STATES[s] ?? STATES.unknown

export const isStopped = (s: TorrentState): boolean => s === 'stoppedDL' || s === 'stoppedUP'
export const isChecking = (s: TorrentState): boolean => s === 'checkingDL' || s === 'checkingUP' || s === 'checkingResumeData'
export const isErrored = (s: TorrentState): boolean => s === 'error' || s === 'missingFiles' || s === 'unknown'
/** Has all its wanted data (seeding side). */
export const isCompleteState = (s: TorrentState): boolean =>
  s === 'uploading' || s === 'forcedUP' || s === 'stalledUP' || s === 'queuedUP' || s === 'stoppedUP' || s === 'checkingUP'
export const isDownloadingState = (s: TorrentState): boolean =>
  s === 'downloading' || s === 'forcedDL' || s === 'metaDL' || s === 'forcedMetaDL' || s === 'stalledDL' || s === 'queuedDL' || s === 'checkingDL'

/**
 * The sidebar's status filters, with qBittorrent's own semantics (src/webui/www/private/scripts/dynamicTable.js
 * applyFilter): e.g. "active" means moving data now, "stalled" covers both directions.
 */
export type StatusFilter =
  | 'all'
  | 'downloading'
  | 'seeding'
  | 'completed'
  | 'running'
  | 'stopped'
  | 'active'
  | 'inactive'
  | 'stalled'
  | 'stalled_uploading'
  | 'stalled_downloading'
  | 'checking'
  | 'moving'
  | 'errored'

export const STATUS_FILTERS: StatusFilter[] = [
  'all',
  'downloading',
  'seeding',
  'completed',
  'running',
  'stopped',
  'active',
  'inactive',
  'stalled',
  'stalled_uploading',
  'stalled_downloading',
  'checking',
  'moving',
  'errored',
]

type StatusFields = Pick<Torrent, 'state' | 'dlspeed' | 'upspeed'>

export function matchesStatus(t: StatusFields, f: StatusFilter): boolean {
  const s = t.state
  switch (f) {
    case 'all':
      return true
    case 'downloading':
      // Every "…DL" state, stopped and queued ones included, as in qBittorrent.
      return s === 'downloading' || s.endsWith('DL')
    case 'seeding':
      return s === 'uploading' || s === 'forcedUP' || s === 'stalledUP' || s === 'queuedUP' || s === 'checkingUP'
    case 'completed':
      return s === 'uploading' || s.endsWith('UP')
    case 'running':
      return !isStopped(s)
    case 'stopped':
      return isStopped(s)
    case 'active':
      return s === 'stalledDL' ? t.upspeed > 0 : s === 'metaDL' || s === 'forcedMetaDL' || s === 'downloading' || s === 'forcedDL' || s === 'uploading' || s === 'forcedUP'
    case 'inactive':
      return !matchesStatus(t, 'active')
    case 'stalled':
      return s === 'stalledUP' || s === 'stalledDL'
    case 'stalled_uploading':
      return s === 'stalledUP'
    case 'stalled_downloading':
      return s === 'stalledDL'
    case 'checking':
      return isChecking(s)
    case 'moving':
      return s === 'moving'
    case 'errored':
      return isErrored(s)
  }
}

/** "a, b" → ['a', 'b'] */
export function tagList(tags: string | undefined): string[] {
  if (!tags) return []
  return tags
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean)
}

/** The host of a tracker URL ("tracker.example.org"), or the URL itself when it does not parse; '' for none. */
export function trackerHost(url: string): string {
  if (!url) return ''
  // udp:// is not a "special" scheme: some engines parse it with an empty hostname. qBittorrent reads it as https.
  try {
    const host = new URL(url.replace(/^udp:/i, 'https:')).hostname
    if (host) return host
  } catch {
    // not a URL: try the pattern
  }
  const m = url.match(/^[a-z][a-z0-9+.-]*:\/\/(?:[^@/]*@)?(\[[^\]]+\]|[^/:?#]+)/i)
  return m ? m[1]! : url
}

/** The category's parent chain for subcategories ("a/b/c" → ['a', 'a/b', 'a/b/c']). */
export function categoryChain(name: string): string[] {
  const parts = name.split('/').filter(Boolean)
  return parts.map((_, i) => parts.slice(0, i + 1).join('/'))
}

/** Is `torrentCat` the category `filter` itself or (with subcategories on) one below it? */
export function inCategory(torrentCat: string, filter: string, subcategories: boolean): boolean {
  if (torrentCat === filter) return true
  return subcategories && torrentCat.startsWith(filter + '/')
}

/** A tag: not empty, no comma (the API joins lists with commas), no white space at either end. */
export const validTagName = (s: string): boolean => s.length > 0 && !s.includes(',') && s === s.trim()

/** "a, b,,c" → ['a', 'b', 'c']: trimmed, each once. */
export function splitTagInput(s: string): string[] {
  return [...new Set(s.split(',').map((x) => x.trim()).filter(Boolean))]
}
