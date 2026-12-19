import type { LogEntry, PeerLogEntry } from '~/api/types'
import { formatDateTime } from '~/lib/format'
import { logSeconds } from './buffer'

/** qBittorrent's message types: each is a bit, so a set of them (the level filter) is a mask. */
export type LevelKey = 'normal' | 'info' | 'warning' | 'critical'

export const LEVELS: readonly { type: number; key: LevelKey }[] = [
  { type: 1, key: 'normal' },
  { type: 2, key: 'info' },
  { type: 4, key: 'warning' },
  { type: 8, key: 'critical' },
]

export const ALL_LEVELS: number = 15

export const validMask = (m: number): boolean => Number.isInteger(m) && m >= 0 && m <= ALL_LEVELS

/** The level of a message type; an unknown type (a newer server's) counts as normal rather than vanishing. */
export function levelOf(type: number): { type: number; key: LevelKey } {
  return LEVELS.find((l) => l.type === type) ?? LEVELS[0]!
}

export type LevelCounts = Record<LevelKey, number>

/** The search text as matched: trimmed, lower case ('' = no text filter). */
export const needle = (text: string): string => text.trim().toLowerCase()

export interface MainFilter {
  rows: readonly LogEntry[]
  /** Entries of each level among those the text matches, so each chip tells what turning it on would show. */
  counts: LevelCounts
}

/** The general log's visible rows: the levels in `mask` whose message contains `text` (any case). */
export function filterMain(rows: readonly LogEntry[], mask: number, text: string): MainFilter {
  const q = needle(text)
  const counts: LevelCounts = { normal: 0, info: 0, warning: 0, critical: 0 }
  const out: LogEntry[] = []
  for (const r of rows) {
    if (q && !r.message.toLowerCase().includes(q)) continue
    const lv = levelOf(r.type)
    counts[lv.key]++
    if (mask & lv.type) out.push(r)
  }
  // Nothing filtered out: hand back the same list, so the table sees no change.
  return { rows: out.length === rows.length ? rows : out, counts }
}

/** The blocked-IP log's visible rows: those whose IP or reason contains `text` (any case). */
export function filterPeers(rows: readonly PeerLogEntry[], text: string): readonly PeerLogEntry[] {
  const q = needle(text)
  if (!q) return rows
  return rows.filter((r) => r.ip.toLowerCase().includes(q) || r.reason.toLowerCase().includes(q))
}

/** "2026-12-19 08:30:05" in local time. */
export const logTime = (timestamp: number): string => formatDateTime(logSeconds(timestamp))

/** A copied line of the general log: "time - level - message". */
export function mainLine(e: LogEntry, levelLabel: (k: LevelKey) => string): string {
  return `${logTime(e.timestamp)} - ${levelLabel(levelOf(e.type).key)} - ${e.message}`
}

/** A copied line of the blocked-IP log: "time - IP - blocked/banned - reason" (no reason, no last part). */
export function peerLine(e: PeerLogEntry, statusLabel: (blocked: boolean) => string): string {
  const head = `${logTime(e.timestamp)} - ${e.ip} - ${statusLabel(e.blocked)}`
  return e.reason ? `${head} - ${e.reason}` : head
}

/**
 * A row's name for its menu or sheet (what a screen reader announces): the start of its text on one line, cut with "…"
 * past `max` characters. '' for a row with no text.
 */
export function rowLabel(text: string, max = 60): string {
  const line = text.replace(/\s+/g, ' ').trim()
  const chars = [...line]
  return chars.length > max ? `${chars.slice(0, max - 1).join('').trimEnd()}…` : line
}
