import { createRoot, createSignal } from 'solid-js'
import { describe, expect, it } from 'vitest'
import type { LogRow } from '~/pages/log/buffer'
import { createTail } from '~/pages/log/tail'

const ROW = 28
const rows = (from: number, to: number): LogRow[] => Array.from({ length: to - from + 1 }, (_, i) => ({ id: from + i, timestamp: 0 }))

/** A scroll box `view()` px tall whose content is as tall as the rows (jsdom lays nothing out). */
function fakeBox(count: () => number, rowH: () => number, view: () => number): HTMLElement {
  const el = document.createElement('div')
  let top = 0
  const content = () => Math.max(view(), count() * rowH())
  Object.defineProperty(el, 'clientHeight', { get: view })
  Object.defineProperty(el, 'scrollHeight', { get: content })
  Object.defineProperty(el, 'scrollTop', {
    get: () => top,
    set: (v: number) => (top = Math.max(0, Math.min(v, content() - view()))),
  })
  return el
}

function setup(initial: LogRow[], followOn = true) {
  return createRoot((dispose) => {
    const [list, setList] = createSignal<readonly LogRow[]>(initial)
    const [follow, setFollow] = createSignal(followOn)
    const [rowH, setRowH] = createSignal(ROW)
    let view = 10 * ROW
    const tail = createTail({ rows: list, rowHeight: rowH, follow })
    const box = fakeBox(() => list().length, rowH, () => view)
    tail.attach(box)
    const userScroll = (top: number) => {
      box.scrollTop = top
      box.dispatchEvent(new Event('scroll'))
    }
    const setView = (px: number) => (view = px)
    return { tail, box, setList, setFollow, setRowH, setView, userScroll, dispose }
  })
}

describe('follow the tail', () => {
  it('keeps the newest row in view while following', () => {
    const t = setup(rows(0, 29))
    expect(t.box.scrollTop).toBe(20 * ROW)
    t.setList(rows(0, 39))
    expect(t.box.scrollTop).toBe(30 * ROW)
    expect(t.tail.active()).toBe(true)
    t.dispose()
  })

  it('pauses when the user scrolls up, and resumes at the bottom', () => {
    const t = setup(rows(0, 29))
    t.userScroll(5 * ROW)
    expect(t.tail.paused()).toBe(true)
    expect(t.tail.active()).toBe(false)
    t.setList(rows(0, 39))
    expect(t.box.scrollTop).toBe(5 * ROW) // left where the user is reading
    t.userScroll(30 * ROW)
    expect(t.tail.paused()).toBe(false)
    t.setList(rows(0, 49))
    expect(t.box.scrollTop).toBe(40 * ROW)
    t.dispose()
  })

  it('resumes on demand', () => {
    const t = setup(rows(0, 29))
    t.userScroll(0)
    t.tail.resume()
    expect(t.tail.active()).toBe(true)
    expect(t.box.scrollTop).toBe(20 * ROW)
    t.dispose()
  })

  it('not following, holds the top entry in place when old rows are trimmed', () => {
    const t = setup(rows(0, 29), false)
    expect(t.box.scrollTop).toBe(0)
    t.userScroll(8 * ROW + 3) // entry 8 at the top
    t.setList(rows(5, 39)) // five rows fell off the front
    expect(t.box.scrollTop).toBe(3 * ROW + 3)
    t.dispose()
  })

  it('stays at the newest row when the view gets shorter', () => {
    const t = setup(rows(0, 29))
    t.setView(6 * ROW)
    // The layout moved the view (a scroll event may come with it): not the user scrolling up.
    t.box.dispatchEvent(new Event('scroll'))
    expect(t.tail.active()).toBe(true)
    expect(t.box.scrollTop).toBe(24 * ROW)
    t.dispose()
  })

  it('stays at the newest row when the rows get taller (phone layout)', () => {
    const t = setup(rows(0, 29))
    t.setRowH(44)
    expect(t.box.scrollTop).toBe(30 * 44 - 10 * ROW)
    t.dispose()
  })

  it('not following, holds the top entry even before any scroll event came', () => {
    const t = setup(rows(0, 29), false)
    t.box.scrollTop = 8 * ROW // entry 8 at the top; its scroll event has not arrived
    t.setList(rows(5, 39))
    expect(t.box.scrollTop).toBe(3 * ROW)
    t.dispose()
  })

  it('jumps to the newest row when following is switched on', () => {
    const t = setup(rows(0, 29), false)
    t.setFollow(true)
    expect(t.box.scrollTop).toBe(20 * ROW)
    t.dispose()
  })
})
