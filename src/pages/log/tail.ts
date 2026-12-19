import { createEffect, createSignal, on, onCleanup, type Accessor } from 'solid-js'
import type { LogRow } from './buffer'
import { anchorAt, anchoredScrollTop, atBottom, type ScrollAnchor } from './scroll'

export interface Tail {
  /** Hooks the table's scroll box up (call once it is on the page). */
  attach(box: HTMLElement): void
  /** Following is on and the view is at the newest row. */
  active: Accessor<boolean>
  /** Following was switched on but the user scrolled up to read: a scroll back to the bottom resumes it. */
  paused: Accessor<boolean>
  /** Shows the newest row. */
  toBottom(): void
  /** Ends a pause: back to the newest row. */
  resume(): void
}

/**
 * Keeps a log table at its newest row while `follow()` is on, like `tail -f`: new rows scroll into view. Scrolling up
 * pauses that without switching it off, and reaching the bottom again resumes it. Not following, the entry at the top of
 * the view stays put when old rows are trimmed or a filter changes.
 */
export function createTail(o: { rows: Accessor<readonly LogRow[]>; rowHeight: Accessor<number>; follow: Accessor<boolean> }): Tail {
  let box: HTMLElement | undefined
  let anchor: ScrollAnchor | null = null
  const [paused, setPaused] = createSignal(false)
  const active = () => o.follow() && !paused()

  const toBottom = () => {
    if (box) box.scrollTop = box.scrollHeight
  }

  /** The box's height when last seen: a change means the layout moved the view, not the user. */
  let height = 0
  /** The box changed height (window resized, toolbar wrapped): while following, stay at the newest row. */
  const resized = (): boolean => {
    if (!box || box.clientHeight === height) return false
    height = box.clientHeight
    if (active()) toBottom()
    return true
  }

  const onScroll = () => {
    if (!box || (resized() && active())) return
    anchor = anchorAt(o.rows(), box.scrollTop, o.rowHeight())
    if (o.follow()) setPaused(!atBottom(box.scrollTop, box.clientHeight, box.scrollHeight, o.rowHeight() / 2))
  }

  // Rows or their height changed (a phone turned, the window crossed the phone width); render effects have laid the
  // table out by now: follow the end, or hold the top entry in place.
  createEffect(
    on([o.rows, o.rowHeight], ([rows, rowH], prev) => {
      if (!box) return
      if (active()) return toBottom()
      // Not scrolled yet (the view opened at the top with following off): the entry that was at the top before.
      const at = anchor ?? (prev ? anchorAt(prev[0], box.scrollTop, prev[1]) : null)
      if (!at) return
      const top = anchoredScrollTop(rows, at, rowH, box.scrollTop)
      if (top !== null) box.scrollTop = top
    }),
  )
  // Switched on (or resumed): jump to the newest row. Switched off: nothing moves.
  createEffect(on(active, (a) => a && toBottom(), { defer: true }))
  createEffect(on(o.follow, (f) => !f && setPaused(false), { defer: true }))

  return {
    attach(el) {
      box = el
      height = el.clientHeight
      el.addEventListener('scroll', onScroll, { passive: true })
      // A box that grows or shrinks scrolls nothing, so no scroll event says the newest row went out of view.
      const ro = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(() => resized())
      ro?.observe(el)
      onCleanup(() => {
        el.removeEventListener('scroll', onScroll)
        ro?.disconnect()
      })
      if (active()) toBottom()
    },
    active,
    paused,
    toBottom,
    resume: () => {
      setPaused(false)
      toBottom()
    },
  }
}
