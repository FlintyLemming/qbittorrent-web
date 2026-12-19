import { onCleanup } from 'solid-js'

/**
 * Touch multi-select (openlist-web's lib/longpress + files/touch): holding a row still for 500 ms selects it and turns
 * on selection mode, where taps toggle rows instead of opening their sheet.
 */

/** Held this long without moving: a long press. */
export const LONG_PRESS_MS = 500
/** Moving farther than this is a scroll, not a press. */
export const PRESS_SLOP = 10

export interface PressTimers {
  set(fn: () => void, ms: number): unknown
  clear(id: unknown): void
}

// Looked up at call time, so fake timers installed later still apply.
const realTimers: PressTimers = {
  set: (fn, ms) => setTimeout(fn, ms),
  clear: (id) => clearTimeout(id as ReturnType<typeof setTimeout>),
}

export interface LongPress {
  /** A finger went down on `key`. While another finger's press is tracked, a second finger cancels that press instead. */
  down(id: number, key: string, x: number, y: number): void
  /** The tracked finger moved: farther than the slop cancels the press. */
  move(id: number, x: number, y: number): void
  /** The tracked finger lifted: 'long' if the press fired, 'tap' if it was short, null if cancelled. */
  up(id: number): 'long' | 'tap' | null
  /** Fires the pending press now (the browser long-pressed first). True once fired, also when it already was. */
  fire(): boolean
  /** Stops the pending fire; the press stays tracked until it ends. */
  cancel(): void
  /** Forgets everything (pointercancel, unmount). */
  end(): void
  readonly active: boolean
}

/** The long-press state machine for one finger at a time; `onLong` gets the pressed item's key. */
export function createLongPress(onLong: (key: string) => void, timers: PressTimers = realTimers, ms = LONG_PRESS_MS, slop = PRESS_SLOP): LongPress {
  let p: { id: number; key: string; x: number; y: number; state: 'pending' | 'fired' | 'cancelled' } | null = null
  let timer: unknown = null
  const stop = () => {
    if (timer !== null) timers.clear(timer)
    timer = null
  }
  const fire = () => {
    if (!p || p.state === 'cancelled') return false
    if (p.state === 'pending') {
      stop()
      p.state = 'fired'
      onLong(p.key)
    }
    return true
  }
  const cancel = () => {
    stop()
    if (p && p.state === 'pending') p.state = 'cancelled'
  }
  return {
    down(id, key, x, y) {
      if (p && p.id !== id) return cancel()
      stop()
      p = { id, key, x, y, state: 'pending' }
      timer = timers.set(fire, ms)
    },
    move(id, x, y) {
      if (p?.id === id && p.state === 'pending' && Math.hypot(x - p.x, y - p.y) > slop) cancel()
    },
    up(id) {
      if (p?.id !== id) return null
      const r = p.state === 'fired' ? 'long' : p.state === 'pending' ? 'tap' : null
      stop()
      p = null
      return r
    },
    fire,
    cancel,
    end() {
      stop()
      p = null
    },
    get active() {
      return p !== null
    },
  }
}

/**
 * Long-press tracking for the rows of one list: `start` on a touch press of a row. A move past the slop, a scroll, a
 * second finger or a cancelled pointer drops the press. Call inside a component (cleans up on unmount).
 */
export function createTouchPress(onLong: (key: string) => void) {
  let swallow = false
  const lp = createLongPress((key) => {
    swallow = true
    onLong(key)
  })
  const move = (e: PointerEvent) => lp.move(e.pointerId, e.clientX, e.clientY)
  const up = (e: PointerEvent) => {
    lp.up(e.pointerId)
    if (!lp.active) unwatch()
  }
  const drop = () => {
    lp.end()
    unwatch()
  }
  // Registered while the row's own pointerdown is handled, so this only sees later presses: another finger.
  const other = () => lp.cancel()
  const scrolled = () => lp.cancel()
  const opts = { capture: true } as const
  const watch = () => {
    window.addEventListener('pointermove', move, opts)
    window.addEventListener('pointerup', up, opts)
    window.addEventListener('pointercancel', drop, opts)
    window.addEventListener('pointerdown', other, opts)
    document.addEventListener('scroll', scrolled, opts)
  }
  function unwatch() {
    window.removeEventListener('pointermove', move, opts)
    window.removeEventListener('pointerup', up, opts)
    window.removeEventListener('pointercancel', drop, opts)
    window.removeEventListener('pointerdown', other, opts)
    document.removeEventListener('scroll', scrolled, opts)
  }
  onCleanup(drop)

  return {
    start(e: PointerEvent, key: string) {
      swallow = false
      lp.down(e.pointerId, key, e.clientX, e.clientY)
      watch()
    },
    /**
     * A `contextmenu` on a row. During a touch press it is the browser's own long press (Android, sometimes before our
     * 500 ms): it counts as ours, once. True when it was touch: the caller keeps both the browser and the app menu away.
     */
    contextMenu(e: MouseEvent): boolean {
      if (lp.active) {
        lp.fire()
        return true
      }
      return (e as PointerEvent).pointerType === 'touch'
    },
    /** True once after a long press fired: the click some browsers send when the finger lifts is not a tap. */
    takeClick(): boolean {
      const s = swallow
      swallow = false
      return s
    },
    /** A mouse or pen press: nothing left over from an earlier touch may eat its click. */
    reset() {
      swallow = false
    },
  }
}
