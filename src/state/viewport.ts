import { createSignal } from 'solid-js'

/**
 * Narrow screens (spec §15: below 768px). Must equal the `@media` query in mobile.css (a test pins the two together).
 * Uses `max-width: 767.98px` rather than Media Queries Level 4 `(width < 768px)` so iOS < 16.4 Safari and older
 * WeChat/X5 WebViews still apply the phone layout while avoiding a gap at fractional widths.
 */
export const NARROW_QUERY = '(max-width: 767.98px)'

const [narrow, setNarrow] = createSignal(false)
/** The phone layout is on: the parts whose structure differs (drawer, toolbar, columns, address) switch on this. */
export { narrow }

let stop: (() => void) | null = null

/** Follows the window width. Without `matchMedia` (jsdom) the wide layout stays. `mm` is for tests; calling again replaces. */
export function initViewport(mm: ((q: string) => MediaQueryList) | undefined = globalThis.matchMedia?.bind(globalThis)): void {
  stop?.()
  stop = null
  if (!mm) return void setNarrow(false)
  const m = mm(NARROW_QUERY)
  setNarrow(m.matches)
  const on = (e: MediaQueryListEvent) => setNarrow(e.matches)
  m.addEventListener('change', on)
  stop = () => m.removeEventListener('change', on)
}

/**
 * Browsers without `dvh` (Chrome before 108, Safari before 15.4, many in-app and phone-maker browsers): their `100vh` is
 * the height with the browser's own bars hidden, so the app's bottom (the status bar, the multi-select bar, a form's save
 * bar) would sit under the bars while they show. These get `--app-h`, the height actually visible, which the sheets fall
 * back to. Returns the undo; with `dvh` it does nothing.
 */
export function trackAppHeight(win: Window & typeof globalThis = window): () => void {
  if (typeof win.CSS?.supports === 'function' && win.CSS.supports('height', '100dvh')) return () => {}
  const root = win.document.documentElement
  const set = () => root.style.setProperty('--app-h', `${win.innerHeight}px`)
  set()
  win.addEventListener('resize', set)
  win.addEventListener('orientationchange', set)
  return () => {
    win.removeEventListener('resize', set)
    win.removeEventListener('orientationchange', set)
    root.style.removeProperty('--app-h')
  }
}
