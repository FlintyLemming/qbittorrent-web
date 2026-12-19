import { createEffect, createMemo, createSignal, on, onCleanup, type Accessor } from 'solid-js'
import { navigate, route } from '~/state/router'

/** A media query as a signal (false without matchMedia, as in tests, unless told otherwise). */
export function createMedia(query: string, fallback = false): Accessor<boolean> {
  const mm = typeof globalThis.matchMedia === 'function' ? globalThis.matchMedia(query) : null
  const [on, setOn] = createSignal(mm ? mm.matches : fallback)
  if (mm) {
    const f = (e: MediaQueryListEvent) => setOn(e.matches)
    mm.addEventListener('change', f)
    onCleanup(() => mm.removeEventListener('change', f))
  }
  return on
}

export interface Panes<P extends string> {
  /** The pane the address asks for (the first level when it names none). */
  pane: Accessor<P>
  /** Goes one or more levels down: a new history entry, so the phone's Back comes up again. */
  go: (p: P) => void
  /** The toolbar's back arrow: the history entry we added, else the level above in place. */
  back: () => void
}

/**
 * A phone shows one pane at a time; which one is a level in the address ("#/rss?pane=list"), so the phone's own Back
 * gesture goes up a level as the toolbar's arrow does. `levels[0]` is the top, with no `pane` in the address.
 */
export function createPanes<P extends string>(path: string, levels: readonly P[]): Panes<P> {
  const level = createMemo(() => Math.max(0, levels.indexOf(route().query.get('pane') as P)))
  // History entries this page added: going up returns through them rather than adding more.
  let pushed = 0
  /** When a move back through history was asked for; cleared once it lands. */
  let goneAt = -Infinity
  createEffect(on(level, (now, prev) => {
    goneAt = -Infinity
    if (prev !== undefined && now < prev) pushed = Math.max(0, pushed - (prev - now))
  }))
  const to = (i: number, replace: boolean) =>
    navigate(path, { replace, query: i > 0 ? { pane: levels[i] } : undefined })
  /**
   * Up `k` levels: back through entries we added, else in place (an address opened directly has none below it). The
   * history moves later: a second tap before it lands, which would go back once more and off the page, is ignored.
   */
  const up = (k: number) => {
    if (pushed < k) return to(level() - k, true)
    if (Date.now() - goneAt < 400) return
    goneAt = Date.now()
    history.go(-k)
  }
  return {
    pane: () => levels[level()]!,
    go(p) {
      const i = levels.indexOf(p)
      if (i < 0 || i === level()) return
      if (i < level()) return up(level() - i)
      pushed++
      to(i, false)
    },
    back() {
      if (level() > 0) up(1)
    },
  }
}
