/**
 * Touch taps act at once (spec §8.4), so a double tap's second tap, or a finger that bounces, acts on whatever the first
 * tap brought up or uncovered: the item under the finger in a bottom sheet that has just opened, the avatar under the
 * viewer's ×, a file row under a dialog's 确定. These helpers keep such a tap from doing anything. A quick tap somewhere
 * else (the sheet item you meant), mouse clicks, keys and clicks made by script (`input.click()` opening the file picker)
 * are left alone.
 */

/** A double tap's two taps come at most this far apart (ms); the same interval as the file list's (`DOUBLE_TAP_MS`). */
export const FENCE_MS = 350
/** ...and this close (px): a second tap farther off is a tap of its own (the neighbour of a 44px sheet item, say). */
export const FENCE_PX = 32

let touch = false
/** Where the last finger came down, and where the tap that fenced came down (the first of a would-be double tap). */
let at = { x: 0, y: 0 }
let origin = at
let until = Number.NEGATIVE_INFINITY
let stop: (() => void) | null = null

const now = () => performance.now()

/**
 * Starts watching which pointer the user presses with, and where, and dropping the taps `fenceTaps` fences off. Once, at
 * startup; calling again replaces. `real` tells a click the user made from one a script made (tests stand in for the
 * browser's `isTrusted`). Returns the undo (tests).
 */
export function installTapFence(real: (e: MouseEvent) => boolean = (e) => e.isTrusted): () => void {
  stop?.()
  const eat = (e: MouseEvent) => {
    if (!tapFenced(e.clientX, e.clientY) || !real(e)) return
    e.preventDefault()
    e.stopImmediatePropagation()
  }
  const opts = { capture: true, passive: true } as const
  const onPointer = (e: PointerEvent) => {
    touch = e.pointerType === 'touch'
    at = { x: e.clientX, y: e.clientY }
  }
  // Browsers without Pointer Events (iOS before 13) still say a finger is down, and where.
  const onTouch = (e: TouchEvent) => {
    touch = true
    const t = e.touches[0]
    if (t) at = { x: t.clientX, y: t.clientY }
  }
  window.addEventListener('pointerdown', onPointer, opts)
  window.addEventListener('touchstart', onTouch, opts)
  window.addEventListener('click', eat, true)
  stop = () => {
    window.removeEventListener('pointerdown', onPointer, opts)
    window.removeEventListener('touchstart', onTouch, opts)
    window.removeEventListener('click', eat, true)
    touch = false
    until = Number.NEGATIVE_INFINITY
    stop = null
  }
  return stop
}

/**
 * A layer (bottom sheet, dialog, drawer, viewer) has just opened or closed. When a finger did it, a tap within `FENCE_MS`
 * and `FENCE_PX` of that finger is a double tap's second tap, landing on the new layer or on what lay under the old one:
 * dropped. The click being handled now has already been seen, so it still acts.
 */
export function fenceTaps(): void {
  if (!stop || !touch) return
  origin = at
  until = now() + FENCE_MS
}

/** A press or click at (x, y) now is the second tap of a double tap that `fenceTaps` fenced off. */
export const tapFenced = (x: number, y: number): boolean =>
  now() < until && Math.abs(x - origin.x) <= FENCE_PX && Math.abs(y - origin.y) <= FENCE_PX

/**
 * Eats the click that ends the press being handled: whatever the press did on pointerdown (closed a menu, ran a search)
 * has already happened, and the click would land on what is under the finger now. A cancelled press (a scroll), the next
 * press or a key forgets it, so no later click is ever lost.
 */
export function swallowClick(): void {
  const opts = { capture: true } as const
  const swallow = (e: Event) => {
    e.preventDefault()
    e.stopPropagation()
    forget()
  }
  function forget() {
    window.removeEventListener('click', swallow, opts)
    window.removeEventListener('pointerdown', forget, opts)
    window.removeEventListener('pointercancel', forget, opts)
    window.removeEventListener('keydown', forget, opts)
  }
  // Added while this press is still being dispatched (past the window): only later events reach these.
  window.addEventListener('click', swallow, opts)
  window.addEventListener('pointerdown', forget, opts)
  window.addEventListener('pointercancel', forget, opts)
  window.addEventListener('keydown', forget, opts)
}
