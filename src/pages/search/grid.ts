/** Keyboard of the page's two tables (results, plugins): the selection keys of a file list, as openlist-web's tables have. */
import type { SelAction } from '~/lib/selection'

export type KeyLike = Pick<KeyboardEvent, 'key' | 'ctrlKey' | 'metaKey' | 'shiftKey' | 'altKey'>

/**
 * The selection change for a key, or null when the key is not one: arrows move (Shift grows the range, Ctrl/⌘ moves
 * only the cursor), PageUp/PageDown by `page` rows, Home/End, Space toggles the cursor row, Ctrl/⌘+A selects all,
 * Escape clears.
 */
export function keyAction(e: KeyLike, page: number): SelAction | null {
  const mod = e.ctrlKey || e.metaKey
  if (e.altKey) return null
  switch (e.key) {
    case 'ArrowDown':
      return { t: 'move', delta: 1, extend: e.shiftKey, keep: mod && !e.shiftKey }
    case 'ArrowUp':
      return { t: 'move', delta: -1, extend: e.shiftKey, keep: mod && !e.shiftKey }
    case 'PageDown':
      return { t: 'move', delta: Math.max(1, page), extend: e.shiftKey }
    case 'PageUp':
      return { t: 'move', delta: -Math.max(1, page), extend: e.shiftKey }
    case 'Home':
      return { t: 'home', extend: e.shiftKey }
    case 'End':
      return { t: 'end', extend: e.shiftKey }
    case ' ':
      return mod ? null : { t: 'space' }
    case 'a':
    case 'A':
      return mod ? { t: 'all' } : null
    case 'Escape':
      return { t: 'clear' }
    default:
      return null
  }
}

/** The menu key, or Shift+F10: opens the context menu of the cursor row. */
export const isMenuKey = (e: KeyLike): boolean => e.key === 'ContextMenu' || (e.shiftKey && e.key === 'F10')

export { modShortcut } from '~/lib/keys'
