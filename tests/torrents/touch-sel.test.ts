import { describe, expect, it, vi } from 'vitest'
import { emptySel, reduceSel } from '~/lib/selection'
import { detailsTarget, pruneSel, selectedInOrder } from '~/pages/torrents/sel'
import { barTone, stateView } from '~/pages/torrents/stateView'
import { createLongPress, type PressTimers } from '~/pages/torrents/touch'

function fakeTimers() {
  let fn: (() => void) | null = null
  const timers: PressTimers = {
    set: (f) => {
      fn = f
      return 1
    },
    clear: () => {
      fn = null
    },
  }
  return { timers, elapse: () => fn?.() }
}

describe('createLongPress', () => {
  it('fires after the hold and reports a long press on lift', () => {
    const onLong = vi.fn()
    const { timers, elapse } = fakeTimers()
    const lp = createLongPress(onLong, timers)
    lp.down(1, 'h1', 10, 10)
    elapse()
    expect(onLong).toHaveBeenCalledWith('h1')
    expect(lp.up(1)).toBe('long')
    expect(lp.active).toBe(false)
  })

  it('is a tap when lifted early, and nothing once the finger moved', () => {
    const onLong = vi.fn()
    const { timers, elapse } = fakeTimers()
    const lp = createLongPress(onLong, timers)
    lp.down(1, 'h1', 0, 0)
    expect(lp.up(1)).toBe('tap')
    lp.down(1, 'h1', 0, 0)
    lp.move(1, 0, 30)
    elapse()
    expect(lp.up(1)).toBeNull()
    expect(onLong).not.toHaveBeenCalled()
  })

  it('lets a second finger cancel, and the browser fire first', () => {
    const onLong = vi.fn()
    const { timers } = fakeTimers()
    const lp = createLongPress(onLong, timers)
    lp.down(1, 'h1', 0, 0)
    lp.down(2, 'h2', 50, 50)
    expect(lp.fire()).toBe(false)
    lp.end()
    lp.down(3, 'h3', 0, 0)
    expect(lp.fire()).toBe(true)
    expect(lp.fire()).toBe(true)
    expect(onLong).toHaveBeenCalledTimes(1)
  })
})

describe('selection helpers', () => {
  const order = ['a', 'b', 'c', 'd']
  it('keeps the same selection object when every row is still there', () => {
    const s = reduceSel(emptySel, { t: 'range', name: 'c' }, order)
    expect(pruneSel(s, order)).toBe(s)
    expect(pruneSel(emptySel, [])).toBe(emptySel)
  })

  it('drops rows that left and moves the cursor to the nearest one', () => {
    let s = reduceSel(emptySel, { t: 'click', name: 'b' }, order)
    s = reduceSel(s, { t: 'toggle', name: 'c' }, order)
    const next = pruneSel(s, ['a', 'b', 'd'], order)
    expect([...next.selected]).toEqual(['b'])
    expect(next.cursor).toBe('d')
  })

  it('lists the selection in display order', () => {
    const s = { selected: new Set(['d', 'a']), anchor: null, cursor: null }
    expect(selectedInOrder(s, order)).toEqual(['a', 'd'])
    expect(selectedInOrder(emptySel, order)).toEqual([])
  })
})

describe('detailsTarget', () => {
  const screen = new Set(['a', 'b', 'c'])
  const exists = (h: string) => ['a', 'b', 'c', 'gone-from-view'].includes(h)
  const sel = (selected: string[], cursor: string | null) => ({ selected: new Set(selected), anchor: cursor, cursor })

  it('shows the selected cursor row', () => {
    expect(detailsTarget(sel(['b'], 'b'), screen, 'a', exists)).toBe('b')
  })

  it('keeps the last one while it is on screen when the cursor is not selected', () => {
    expect(detailsTarget(sel([], 'b'), screen, 'a', exists)).toBe('a')
    expect(detailsTarget(sel(['c'], 'b'), screen, 'a', exists)).toBe('a')
  })

  it("follows the cursor once the last one is gone or filtered away, else keeps it while it exists", () => {
    expect(detailsTarget(sel([], 'c'), screen, 'deleted', exists)).toBe('c')
    expect(detailsTarget(sel([], 'c'), screen, 'gone-from-view', exists)).toBe('c')
    expect(detailsTarget(sel([], null), screen, 'gone-from-view', exists)).toBe('gone-from-view')
    expect(detailsTarget(sel([], null), screen, 'deleted', exists)).toBeNull()
    expect(detailsTarget(sel([], null), screen, null, exists)).toBeNull()
  })

  it('never shows a selected cursor that has left the screen (before the prune runs)', () => {
    expect(detailsTarget(sel(['x'], 'x'), screen, 'a', exists)).toBe('a')
  })
})

describe('stateView', () => {
  it('colours states by what they do', () => {
    expect(stateView('downloading').tone).toBe('dl')
    expect(stateView('uploading').tone).toBe('up')
    expect(stateView('stoppedUP')).toEqual({ icon: 'check-circle', tone: 'done' })
    expect(stateView('missingFiles').tone).toBe('err')
    expect(stateView(undefined).tone).toBe('err')
    expect(barTone('downloading', 1)).toBe('green')
    expect(barTone('checkingDL', 0.5)).toBe('teal')
    expect(barTone('downloading', 0.5)).toBe('blue')
  })
})
