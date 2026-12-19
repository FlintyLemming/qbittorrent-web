import { describe, expect, it } from 'vitest'
import type { LogRow } from '~/pages/log/buffer'
import { anchorAt, anchoredScrollTop, atBottom } from '~/pages/log/scroll'

const rows = (...ids: number[]): LogRow[] => ids.map((id) => ({ id, timestamp: 0 }))

describe('log scrolling', () => {
  it('knows when the view is at its end', () => {
    expect(atBottom(700, 300, 1000)).toBe(true)
    expect(atBottom(697, 300, 1000)).toBe(true)
    expect(atBottom(600, 300, 1000)).toBe(false)
    expect(atBottom(0, 300, 200)).toBe(true) // shorter than the view
  })

  it('takes the top row as the anchor', () => {
    expect(anchorAt(rows(10, 11, 12), 30, 28)).toEqual({ id: 11, offset: 2 })
    expect(anchorAt(rows(), 0, 28)).toBeNull()
  })

  it('keeps the top entry in place when old rows are trimmed', () => {
    // Entry 11 was at the top (index 2); two rows went off the front, so it is index 0 now and the view moves up with it.
    const before = rows(9, 10, 11, 12, 13)
    const anchor = anchorAt(before, 2 * 28 + 5, 28)!
    expect(anchor).toEqual({ id: 11, offset: 5 })
    expect(anchoredScrollTop(rows(11, 12, 13, 14), anchor, 28, 2 * 28 + 5)).toBe(5)
  })

  it('lands on the next entry when the anchor was filtered away', () => {
    expect(anchoredScrollTop(rows(3, 5, 20, 21), { id: 11, offset: 9 }, 28, 0)).toBe(2 * 28)
    // Past the end: the last row.
    expect(anchoredScrollTop(rows(3, 5), { id: 11, offset: 0 }, 28, 0)).toBe(28)
  })

  it('does nothing when the view is already right', () => {
    expect(anchoredScrollTop(rows(1, 2, 3), { id: 2, offset: 4 }, 28, 32)).toBeNull()
    expect(anchoredScrollTop([], { id: 2, offset: 0 }, 28, 0)).toBeNull()
  })
})
