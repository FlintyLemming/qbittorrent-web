import type { LogEntry, PeerLogEntry } from './types'
import { getJSON } from './http'

export interface LogFilter {
  normal?: boolean
  info?: boolean
  warning?: boolean
  critical?: boolean
}

/** Entries after `lastKnownId` (-1: all the server keeps). */
export const mainLog = (lastKnownId = -1, f: LogFilter = {}): Promise<LogEntry[]> =>
  getJSON<LogEntry[]>('log/main', {
    normal: f.normal ?? true,
    info: f.info ?? true,
    warning: f.warning ?? true,
    critical: f.critical ?? true,
    last_known_id: lastKnownId,
  })

export const peerLog = (lastKnownId = -1): Promise<PeerLogEntry[]> => getJSON<PeerLogEntry[]>('log/peers', { last_known_id: lastKnownId })
