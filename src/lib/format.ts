/**
 * Number and time formatting for torrent data. Sizes use binary (IEC) units as qBittorrent does: 1 KiB = 1024 B.
 * Every formatter takes the raw API value and copes with qBittorrent's sentinels (-1 "unknown", 8640000 "infinite").
 */

const UNITS = ['B', 'KiB', 'MiB', 'GiB', 'TiB', 'PiB', 'EiB']

/** qBittorrent's ETA for "never" (100 days, in seconds). */
export const MAX_ETA = 8640000
/** Ratios at or above this read as infinite (qBittorrent's own cut-off). */
export const MAX_RATIO = 9999

/** "1.5 GiB"; one decimal from KiB up (two below 10 for MiB and larger), none for bytes. Negative → "—". */
export function formatSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return '—'
  if (bytes < 1024) return `${Math.round(bytes)} B`
  let v = bytes
  let i = 0
  while (v >= 1024 && i < UNITS.length - 1) {
    v /= 1024
    i++
  }
  const digits = i >= 2 && v < 10 ? 2 : 1
  return `${v.toFixed(digits)} ${UNITS[i]}`
}

/** "1.2 MiB/s"; 0 → "0 B/s". */
export function formatSpeed(bytesPerSec: number): string {
  if (!Number.isFinite(bytesPerSec) || bytesPerSec < 0) return '—'
  return `${formatSize(bytesPerSec)}/s`
}

/** A rate limit in bytes/s: 0 or less means none, shown as "∞". */
export function formatLimit(bytesPerSec: number): string {
  return !bytesPerSec || bytesPerSec <= 0 ? '∞' : formatSpeed(bytesPerSec)
}

/** Duration parts for i18n: the two largest non-zero units ("1d 3h", "5m 2s"). */
export function durationParts(seconds: number): { d: number; h: number; m: number; s: number } {
  const t = Math.max(0, Math.floor(seconds))
  return { d: Math.floor(t / 86400), h: Math.floor((t % 86400) / 3600), m: Math.floor((t % 3600) / 60), s: t % 60 }
}

export interface DurationLabels {
  d: string
  h: string
  m: string
  s: string
}

/** "1d 3h" / "1天 3小时": the two largest units, the second dropped when zero. `labels` hold the unit suffixes. */
export function formatDuration(seconds: number, labels: DurationLabels = { d: 'd', h: 'h', m: 'm', s: 's' }): string {
  if (!Number.isFinite(seconds) || seconds < 0) return '—'
  const p = durationParts(seconds)
  const seq: [number, string][] = [
    [p.d, labels.d],
    [p.h, labels.h],
    [p.m, labels.m],
    [p.s, labels.s],
  ]
  const first = seq.findIndex(([v]) => v > 0)
  if (first < 0) return `0${labels.s}`
  const out = [`${seq[first]![0]}${seq[first]![1]}`]
  const next = seq[first + 1]
  if (next && next[0] > 0) out.push(`${next[0]}${next[1]}`)
  return out.join(' ')
}

/** ETA: "∞" for qBittorrent's infinite marker, "—" when unknown or done. */
export function formatEta(seconds: number, labels?: DurationLabels): string {
  if (!Number.isFinite(seconds) || seconds >= MAX_ETA) return '∞'
  if (seconds < 0) return '—'
  return formatDuration(seconds, labels)
}

/** "1.23"; -1 → "—"; ≥ 9999 → "∞". */
export function formatRatio(ratio: number): string {
  if (!Number.isFinite(ratio) || ratio < 0) return '—'
  if (ratio >= MAX_RATIO) return '∞'
  return ratio.toFixed(2)
}

/** progress 0–1 → "45.3%" (one decimal; 100% only when complete, never by rounding up 99.96%). */
export function formatPercent(progress: number): string {
  if (!Number.isFinite(progress) || progress <= 0) return '0%'
  if (progress >= 1) return '100%'
  const v = Math.floor(progress * 1000) / 10
  return `${v.toFixed(1)}%`
}

const pad = (n: number) => String(n).padStart(2, '0')

/** Unix seconds → "2026-12-07 18:14" in local time; 0 / negative (qBittorrent's "never") → "—". */
export function formatDate(unixSeconds: number): string {
  if (!Number.isFinite(unixSeconds) || unixSeconds <= 0) return '—'
  const d = new Date(unixSeconds * 1000)
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`
}

/** Same as formatDate with seconds. */
export function formatDateTime(unixSeconds: number): string {
  if (!Number.isFinite(unixSeconds) || unixSeconds <= 0) return '—'
  const d = new Date(unixSeconds * 1000)
  return `${formatDate(unixSeconds)}:${pad(d.getSeconds())}`
}

/** A count of peers: "12 (340)" for connected (in swarm); a negative swarm count is left out. */
export function formatPeers(connected: number, total: number): string {
  return total >= 0 ? `${connected} (${total})` : String(connected)
}

/** Parses a user-typed size like "1.5 GiB", "200 MB", "512k" or "100" (bytes) to bytes; null when it is not one. */
export function parseSize(input: string): number | null {
  const m = input.trim().match(/^(\d+(?:\.\d+)?)\s*([kmgtp]?)(i?b?)?$/i)
  if (!m) return null
  const n = Number(m[1])
  const pow = ' kmgtp'.indexOf((m[2] || ' ').toLowerCase())
  return Math.round(n * 1024 ** Math.max(0, pow))
}
