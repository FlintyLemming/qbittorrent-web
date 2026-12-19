/** What Tab can reach inside a dialog or a drawer. */
export const FOCUSABLE = 'button:not(:disabled), [href], input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex]:not([tabindex="-1"])'

let home: (() => HTMLElement | null | undefined) | null = null

/**
 * Where focus goes when a modal closes and its opener cannot take it back: nothing had focus (a menu clicked with the
 * mouse gives focus back to the page itself) or the opener has gone. The file page points it at its list, so the list's
 * keys keep working. Returns the undo; an undo after a newer home was set leaves that one alone.
 */
export function setFocusHome(fn: () => HTMLElement | null | undefined): () => void {
  home = fn
  return () => {
    if (home === fn) home = null
  }
}

/** Gives focus back after a modal closes: to `opener` while it is still on the page and can take it, else to the home. */
export function returnFocus(opener: Element | null): void {
  const el = opener as HTMLElement | null
  if (el && el !== document.body && el.isConnected && typeof el.focus === 'function') {
    el.focus()
    if (document.activeElement === el) return
  }
  home?.()?.focus()
}

/** Keeps Tab inside `box` (a modal): past the last stop back to the first, Shift+Tab from the first (or the box) to the last. */
export function cycleTab(e: KeyboardEvent, box: HTMLElement): void {
  const items = [...box.querySelectorAll<HTMLElement>(FOCUSABLE)]
  if (!items.length) return e.preventDefault()
  const first = items[0]!
  const last = items[items.length - 1]!
  if (e.shiftKey && (document.activeElement === first || document.activeElement === box)) {
    e.preventDefault()
    last.focus()
  } else if (!e.shiftKey && document.activeElement === last) {
    e.preventDefault()
    first.focus()
  }
}
