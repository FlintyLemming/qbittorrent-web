import type { Torrent, TorrentProperties } from '~/api/types'
import { t, type DictKey } from '~/i18n'
import { formatDateTime, formatEta, formatDuration, formatLimit, formatRatio, formatSize, formatSpeed, type DurationLabels } from '~/lib/format'
import { isChecking, isErrored, isStopped } from '~/lib/torrent'

/** One label / value pair of the General tab. */
export interface InfoRow {
  label: DictKey
  value: string
  /** Hashes: monospace, with a copy button. */
  mono?: boolean
  copy?: boolean
  /** Spans the whole width (paths, hashes, the comment). */
  wide?: boolean
  /** Links in the value are made clickable (the comment). */
  links?: boolean
}

/** What the General tab shows: torrents/properties, with the live sync fields taking over where both have one. */
export interface GeneralSource {
  props?: TorrentProperties
  torrent?: Torrent
}

const known = (n: number | undefined): n is number => n !== undefined && Number.isFinite(n)
const first = (...vals: (number | undefined)[]): number | undefined => vals.find(known)
const dash = '—'

/** "1.2 GiB" or "1.2 GiB (this session 300 MiB)". */
function withSession(total: number | undefined, session: number | undefined): string {
  if (!known(total)) return dash
  return known(session) ? t('details.with_session', { total: formatSize(total), session: formatSize(session) }) : formatSize(total)
}

/** "3 (40 total)"; a negative swarm count (unknown) is left out. */
function ofTotal(n: number | undefined, total: number | undefined): string {
  if (!known(n)) return dash
  return known(total) && total >= 0 ? t('details.of_total', { n, total }) : String(n)
}

function speedAvg(speed: number | undefined, avg: number | undefined): string {
  if (!known(speed)) return dash
  return known(avg) ? t('details.with_avg', { speed: formatSpeed(speed), avg: formatSpeed(avg) }) : formatSpeed(speed)
}

/** A date; -1 (and 0, and the 4294967295 of older servers) means none yet ("completed on" of an incomplete torrent). */
const date = (s: number | undefined): string => (known(s) && s > 0 && s < 0xffffffff ? formatDateTime(s) : dash)
/** `f(v)`, or a dash when the value is missing. */
const fmt = (v: number | undefined, f: (n: number) => string): string => (known(v) ? f(v) : dash)

/** The 传输 block, in qBittorrent's order (three pairs a line on a wide panel). */
export function transferRows(src: GeneralSource, labels: DurationLabels): InfoRow[] {
  const p = src.props
  const tor = src.torrent
  const active = first(tor?.time_active, p?.time_elapsed)
  const seeded = first(tor?.seeding_time, p?.seeding_time)
  const conns = p?.nb_connections
  const connLimit = p?.nb_connections_limit
  const reannounce = first(tor?.reannounce, p?.reannounce)
  const seen = first(tor?.seen_complete, p?.last_seen)
  const popularity = first(tor?.popularity, p?.popularity)
  const ratio = first(tor?.ratio, p?.share_ratio)
  const rows: InfoRow[] = [
    {
      label: 'details.g.time_active',
      value: !known(active)
        ? dash
        : known(seeded) && seeded > 0
          ? t('details.with_seeded', { time: formatDuration(active, labels), seeded: formatDuration(seeded, labels) })
          : formatDuration(active, labels),
    },
    { label: 'details.g.eta', value: fmt(first(tor?.eta, p?.eta), (eta) => formatEta(eta, labels)) },
    {
      label: 'details.g.connections',
      value: !known(conns) ? dash : known(connLimit) && connLimit > 0 ? t('details.with_max', { n: conns, max: connLimit }) : String(conns),
    },
    { label: 'details.g.downloaded', value: withSession(first(tor?.downloaded, p?.total_downloaded), first(tor?.downloaded_session, p?.total_downloaded_session)) },
    { label: 'details.g.uploaded', value: withSession(first(tor?.uploaded, p?.total_uploaded), first(tor?.uploaded_session, p?.total_uploaded_session)) },
    { label: 'details.g.seeds', value: ofTotal(first(tor?.num_seeds, p?.seeds), first(tor?.num_complete, p?.seeds_total)) },
    { label: 'details.g.dl_speed', value: speedAvg(first(tor?.dlspeed, p?.dl_speed), p?.dl_speed_avg) },
    { label: 'details.g.up_speed', value: speedAvg(first(tor?.upspeed, p?.up_speed), p?.up_speed_avg) },
    { label: 'details.g.peers', value: ofTotal(first(tor?.num_leechs, p?.peers), first(tor?.num_incomplete, p?.peers_total)) },
    { label: 'details.g.dl_limit', value: fmt(first(tor?.dl_limit, p?.dl_limit), formatLimit) },
    { label: 'details.g.up_limit', value: fmt(first(tor?.up_limit, p?.up_limit), formatLimit) },
    { label: 'details.g.wasted', value: fmt(p?.total_wasted, formatSize) },
    { label: 'details.g.ratio', value: fmt(ratio, formatRatio) },
    { label: 'details.g.reannounce', value: known(reannounce) && reannounce >= 0 ? formatDuration(reannounce, labels) : dash },
    { label: 'details.g.last_seen', value: !known(seen) ? dash : seen > 0 && seen < 0xffffffff ? formatDateTime(seen) : t('details.never') },
  ]
  // Popularity: qBittorrent 5.0 and later.
  if (known(popularity)) rows.push({ label: 'details.g.popularity', value: popularity.toFixed(2) })
  return rows
}

/** The 信息 block: what the torrent is (sizes, pieces, dates, hashes, paths, comment). */
export function infoRows(src: GeneralSource): InfoRow[] {
  const p = src.props
  const tor = src.torrent
  const size = first(tor?.total_size, p?.total_size)
  // Unknown until the metadata is in (5.x sends `private: null` then, and the old `is_private` as false).
  const priv = tor?.has_metadata === false ? undefined : (tor?.private ?? p?.is_private ?? p?.isPrivate)
  const pieces =
    p && p.pieces_num > 0
      ? t('details.pieces_value', { n: p.pieces_num, size: formatSize(p.piece_size), have: Math.max(0, p.pieces_have) })
      : dash
  const rows: InfoRow[] = [
    { label: 'details.g.total_size', value: known(size) && size >= 0 ? formatSize(size) : dash },
    { label: 'details.g.pieces', value: pieces },
    { label: 'details.g.created_by', value: p?.created_by || dash },
    { label: 'details.g.added_on', value: date(first(tor?.added_on, p?.addition_date)) },
    { label: 'details.g.completed_on', value: date(first(tor?.completion_on, p?.completion_date)) },
    { label: 'details.g.created_on', value: date(p?.creation_date) },
    { label: 'details.g.private', value: priv === undefined ? dash : priv ? t('common.yes') : t('common.no') },
  ]
  const v1 = tor?.infohash_v1 || p?.infohash_v1 || ''
  const v2 = tor?.infohash_v2 || p?.infohash_v2 || ''
  rows.push(
    { label: 'details.g.hash_v1', value: v1 || dash, mono: !!v1, copy: !!v1, wide: true },
    { label: 'details.g.hash_v2', value: v2 || dash, mono: !!v2, copy: !!v2, wide: true },
  )
  const save = tor?.save_path ?? p?.save_path ?? ''
  rows.push({ label: 'details.g.save_path', value: save || dash, copy: !!save, wide: true })
  const dl = tor?.download_path || p?.download_path || ''
  if (dl) rows.push({ label: 'details.g.download_path', value: dl, copy: true, wide: true })
  const comment = tor?.comment ?? p?.comment ?? ''
  rows.push({ label: 'details.g.comment', value: comment || dash, wide: true, links: !!comment })
  return rows
}

/** A piece of text, or a link when `href` is set. */
export interface Segment {
  text: string
  href?: string
}

// Ends at spaces, quotes, angle brackets and CJK punctuation (Chinese text often follows a URL without a space).
const URL_RE = /\bhttps?:\/\/[^\s<>"'`\u3000-\u303f\uff00-\uffef]+/gi
const TRAILING = new Set([...'.,;:!?\'"]}>。，、；：！？）】」』'])

/** Strips punctuation that ends a sentence rather than the URL; a ")" stays when it closes a "(" inside the URL. */
function trimUrl(url: string): string {
  let u = url
  for (;;) {
    const c = u[u.length - 1]
    if (c === undefined) return u
    if (c === ')') {
      const open = u.split('(').length - 1
      const close = u.split(')').length - 1
      if (open >= close) return u
    } else if (!TRAILING.has(c)) return u
    u = u.slice(0, -1)
  }
}

/**
 * Splits a comment into text and http(s) links. Only those two schemes become links (no javascript:, data:…); the
 * text itself is never parsed as HTML.
 */
export function linkify(text: string): Segment[] {
  const out: Segment[] = []
  let at = 0
  for (const m of text.matchAll(URL_RE)) {
    const url = trimUrl(m[0])
    const start = m.index ?? 0
    if (start > at) out.push({ text: text.slice(at, start) })
    out.push({ text: url, href: url })
    at = start + url.length
  }
  if (at < text.length) out.push({ text: text.slice(at) })
  return out
}

/**
 * Whether the availability bar is worth showing, as qBittorrent's WebUI decides: a torrent with metadata that is still
 * incomplete and running (not stopped, queued, checking or in error).
 */
export function showsAvailability(tor: Pick<Torrent, 'state' | 'progress' | 'has_metadata'> | undefined): boolean {
  if (!tor || tor.has_metadata === false || !(tor.progress < 1)) return false
  const s = tor.state
  return !isStopped(s) && s !== 'queuedDL' && s !== 'queuedUP' && !isChecking(s) && !isErrored(s)
}
