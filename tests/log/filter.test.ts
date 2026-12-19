import { describe, expect, it } from 'vitest'
import type { LogEntry, LogType, PeerLogEntry } from '~/api/types'
import { ALL_LEVELS, filterMain, filterPeers, levelOf, logTime, mainLine, needle, peerLine, rowLabel, validMask } from '~/pages/log/filter'

const entry = (id: number, type: LogType, message: string): LogEntry => ({ id, type, message, timestamp: 1_766_000_000 + id })
const peer = (id: number, ip: string, blocked: boolean, reason: string): PeerLogEntry => ({ id, ip, blocked, reason, timestamp: 1_766_000_000 })

const log = [
  entry(0, 1, 'qBittorrent v5.0.2 started'),
  entry(1, 2, 'Trying to listen on 0.0.0.0:6881'),
  entry(2, 4, 'UPnP/NAT-PMP port mapping failed'),
  entry(3, 8, 'Failed to load torrent: file is corrupt'),
  entry(4, 2, 'Successfully listening on IP'),
]

describe('log filters', () => {
  it('maps message types to levels, unknown ones to normal', () => {
    expect(levelOf(4).key).toBe('warning')
    expect(levelOf(8).key).toBe('critical')
    expect(levelOf(16).key).toBe('normal')
  })

  it('accepts only masks of the four levels', () => {
    expect(validMask(0)).toBe(true)
    expect(validMask(ALL_LEVELS)).toBe(true)
    expect(validMask(16)).toBe(false)
    expect(validMask(2.5)).toBe(false)
    expect(validMask(-1)).toBe(false)
  })

  it('shows everything, as the same list, with no filter', () => {
    const r = filterMain(log, ALL_LEVELS, '  ')
    expect(r.rows).toBe(log)
    expect(r.counts).toEqual({ normal: 1, info: 2, warning: 1, critical: 1 })
  })

  it('filters by level mask', () => {
    const r = filterMain(log, 4 | 8, '')
    expect(r.rows.map((e) => e.id)).toEqual([2, 3])
    // Counts still cover every level, so a chip that is off says what it would add.
    expect(r.counts.info).toBe(2)
    expect(filterMain(log, 0, '').rows).toEqual([])
  })

  it('filters by text, any case, and counts what the text matches', () => {
    const r = filterMain(log, ALL_LEVELS, 'LISTEN')
    expect(r.rows.map((e) => e.id)).toEqual([1, 4])
    expect(r.counts).toEqual({ normal: 0, info: 2, warning: 0, critical: 0 })
    expect(filterMain(log, 1, 'listen').rows).toEqual([])
  })

  it('filters peers by IP or reason', () => {
    const peers = [peer(0, '10.0.0.1', true, 'IP filter'), peer(1, '2001:db8::7', false, 'banned manually'), peer(2, '10.0.0.9', false, '')]
    expect(filterPeers(peers, '')).toBe(peers)
    expect(filterPeers(peers, '10.0').map((p) => p.id)).toEqual([0, 2])
    expect(filterPeers(peers, 'MANUAL').map((p) => p.id)).toEqual([1])
    expect(needle('  Ab ')).toBe('ab')
  })

  it('formats copied lines', () => {
    const time = logTime(log[2]!.timestamp)
    expect(time).toMatch(/^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d$/)
    expect(mainLine(log[2]!, (k) => k.toUpperCase())).toBe(`${time} - WARNING - UPnP/NAT-PMP port mapping failed`)
    const status = (b: boolean) => (b ? 'blocked' : 'banned')
    expect(peerLine(peer(1, '10.0.0.1', true, 'IP filter'), status)).toMatch(/ - 10\.0\.0\.1 - blocked - IP filter$/)
    expect(peerLine(peer(1, '10.0.0.1', false, ''), status)).toMatch(/ - 10\.0\.0\.1 - banned$/)
  })

  it('reads millisecond timestamps of old servers', () => {
    expect(logTime(1_766_000_000_000)).toBe(logTime(1_766_000_000))
  })

  it('names a row by the start of its text, on one line', () => {
    expect(rowLabel('10.0.0.1')).toBe('10.0.0.1')
    expect(rowLabel('  two\n lines\tand tabs ')).toBe('two lines and tabs')
    expect(rowLabel('x'.repeat(80))).toBe(`${'x'.repeat(59)}…`)
    expect(rowLabel('Failed to load torrent: file is corrupt', 20)).toBe('Failed to load torr…')
    expect(rowLabel('word '.repeat(5), 6)).toBe('word…')
    expect([...rowLabel('😀'.repeat(70))]).toHaveLength(60)
    expect(rowLabel('')).toBe('')
  })
})
