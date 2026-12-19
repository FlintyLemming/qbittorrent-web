import { describe, expect, it } from 'vitest'
import { appendRows, indexOfId, logSeconds, lowerBound, maxId, mergeRows, restartedSince, sameEntry, validEntries, type LogRow } from '~/pages/log/buffer'
import { mainEntry, peerEntry } from '~/pages/log/entries'

const rows = (...ids: number[]): LogRow[] => ids.map((id) => ({ id, timestamp: 1_700_000_000 + id }))
const ids = (rs: readonly LogRow[]) => rs.map((r) => r.id)

describe('log buffer', () => {
  it('finds the highest id', () => {
    expect(maxId([])).toBe(-1)
    expect(maxId(rows(3, 9, 4))).toBe(9)
  })

  it('keeps only entries with an id from an array answer, and makes them whole', () => {
    expect(validEntries('nope')).toBeNull()
    expect(validEntries({ id: 1 })).toBeNull()
    const got = validEntries<LogRow>([{ id: 1, timestamp: 5 }, null, { id: 'x', timestamp: 1 }, { id: 2 }, 7, { id: -1, timestamp: 1 }, { id: 1.5, timestamp: 1 }, { id: 3, timestamp: 9 }])
    expect(ids(got!)).toEqual([1, 2, 3])
    // An entry without a time is kept (shown as "—"), not dropped.
    expect(got![1]!.timestamp).toBe(0)
  })

  it('fills in fields a server leaves out', () => {
    const [m] = validEntries([{ id: 4, timestamp: 9 }], mainEntry)!
    expect(m).toEqual({ id: 4, timestamp: 9, type: 1, message: '' })
    const [p] = validEntries([{ id: 5, ip: '10.0.0.1', blocked: 'yes', reason: null }], peerEntry)!
    expect(p).toEqual({ id: 5, timestamp: 0, ip: '10.0.0.1', blocked: false, reason: '' })
  })

  it('tells a restarted server from the same one by the entry it sends back', () => {
    const known = { id: 5, timestamp: 100 }
    // The same server sends the known entry back, unchanged, with whatever came after it.
    expect(restartedSince([{ id: 5, timestamp: 100 }, { id: 6, timestamp: 101 }], known)).toBe(false)
    // More came in than the server keeps: the known entry fell out, but the answer goes on past it.
    expect(restartedSince([{ id: 900, timestamp: 300 }], known)).toBe(false)
    // A restarted server: a shorter log sends nothing, a longer one a different entry under the same id.
    expect(restartedSince([], known)).toBe(true)
    expect(restartedSince([{ id: 2, timestamp: 500 }], known)).toBe(true)
    expect(restartedSince([{ id: 5, timestamp: 501 }, { id: 6, timestamp: 502 }], known)).toBe(true)
    expect(sameEntry({ id: 1, a: 'x' }, { id: 1, a: 'x' })).toBe(true)
    expect(sameEntry({ id: 1, a: 'x' }, { id: 1, a: 'y' })).toBe(false)
    expect(sameEntry({ id: 1 }, { id: 1, a: 'x' })).toBe(false)
  })

  it('appends new entries in id order, skipping seen and cleared ones', () => {
    const start = rows(1, 2, 3)
    expect(ids(appendRows(start, rows(5, 4, 3, 2), -1))).toEqual([1, 2, 3, 4, 5])
    // `after` is the cleared mark: nothing at or below it comes back.
    expect(ids(appendRows([], rows(1, 2, 3, 4), 2))).toEqual([3, 4])
    // Duplicates inside one answer are dropped.
    expect(ids(appendRows([], rows(1, 1, 2), -1))).toEqual([1, 2])
  })

  it('hands back the same list when nothing is new', () => {
    const start = rows(1, 2, 3)
    expect(appendRows(start, rows(2, 3), -1)).toBe(start)
    expect(appendRows(start, [], -1)).toBe(start)
  })

  it('keeps only the newest rows past the cap', () => {
    const got = appendRows(rows(1, 2, 3), rows(4, 5, 6), -1, 4)
    expect(ids(got)).toEqual([3, 4, 5, 6])
    expect(ids(appendRows([], rows(1, 2, 3, 4, 5), -1, 2))).toEqual([4, 5])
  })

  it('merges two sorted lists without duplicates', () => {
    expect(ids(mergeRows(rows(1, 3, 5), rows(2, 3, 6)))).toEqual([1, 2, 3, 5, 6])
    expect(ids(mergeRows(rows(4, 5), rows(1, 2)))).toEqual([1, 2, 4, 5])
    expect(ids(mergeRows(rows(1, 2), rows(3, 4), 3))).toEqual([2, 3, 4])
    const a = rows(1)
    expect(mergeRows(a, [])).toBe(a)
  })

  it('searches by id', () => {
    const rs = rows(2, 4, 6, 8)
    expect(lowerBound(rs, 1)).toBe(0)
    expect(lowerBound(rs, 4)).toBe(1)
    expect(lowerBound(rs, 5)).toBe(2)
    expect(lowerBound(rs, 9)).toBe(4)
    expect(indexOfId(rs, 6)).toBe(2)
    expect(indexOfId(rs, 5)).toBe(-1)
    expect(indexOfId([], 1)).toBe(-1)
  })

  it('reads old servers’ millisecond times as seconds', () => {
    expect(logSeconds(1_700_000_000)).toBe(1_700_000_000)
    expect(logSeconds(1_700_000_000_123)).toBe(1_700_000_000)
  })
})
