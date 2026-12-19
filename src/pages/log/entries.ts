import type { LogEntry, LogType, PeerLogEntry } from '~/api/types'
import type { RawEntry } from './buffer'

const text = (v: unknown): string => (typeof v === 'string' ? v : v === undefined || v === null ? '' : String(v))
const time = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) ? v : 0)

/** An entry of log/main with every field of the right kind (an unknown type stays: it shows as normal). */
export function mainEntry(e: RawEntry): LogEntry {
  return { id: e.id, timestamp: time(e.timestamp), type: (Number.isFinite(e.type) ? e.type : 1) as LogType, message: text(e.message) }
}

/** An entry of log/peers with every field of the right kind. */
export function peerEntry(e: RawEntry): PeerLogEntry {
  return { id: e.id, timestamp: time(e.timestamp), ip: text(e.ip), blocked: e.blocked === true, reason: text(e.reason) }
}
