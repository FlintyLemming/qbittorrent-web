import { shortcutLetter } from '~/lib/keys'
import type { SelAction } from '~/lib/selection'

export type LogCommand = 'copy' | 'selectAll' | 'menu'
export type LogKey = { action: SelAction } | { command: LogCommand } | null

type KeyLike = Pick<KeyboardEvent, 'key' | 'code' | 'shiftKey' | 'ctrlKey' | 'metaKey' | 'altKey' | 'isComposing'>

const letter = (e: KeyLike): string => shortcutLetter(e)

/**
 * Keyboard rules of a log table, Explorer-style like the torrent list: arrows, Page Up/Down, Home/End move the cursor
 * (Shift extends the selection, Ctrl/⌘ moves without selecting), Space toggles, Escape clears; Ctrl/⌘+A selects all,
 * Ctrl/⌘+C copies, the Menu key or Shift+F10 opens the row menu. `page` is the rows a page key moves. Null: not ours.
 */
export function logKeymap(e: KeyLike, page = 10): LogKey {
  if (e.isComposing) return null
  const mod = e.ctrlKey || e.metaKey
  const move = (delta: number): LogKey => ({
    action: { t: 'move', delta, ...(e.shiftKey ? { extend: true } : mod ? { keep: true } : {}) },
  })
  switch (e.key) {
    case 'ArrowDown':
      return e.altKey ? null : move(1)
    case 'ArrowUp':
      return e.altKey ? null : move(-1)
    case 'PageDown':
      return move(Math.max(1, page))
    case 'PageUp':
      return move(-Math.max(1, page))
    case 'Home':
    case 'End': {
      const t = e.key === 'Home' ? 'home' : 'end'
      if (e.shiftKey) return { action: { t, extend: true } }
      return mod ? move(t === 'home' ? -Infinity : Infinity) : { action: { t } }
    }
    case ' ':
      return mod || e.altKey ? null : { action: { t: 'space' } }
    case 'Escape':
      return { action: { t: 'clear' } }
    case 'ContextMenu':
      return { command: 'menu' }
    case 'F10':
      return e.shiftKey ? { command: 'menu' } : null
  }
  if (mod && !e.altKey && !e.shiftKey) {
    const l = letter(e)
    if (l === 'a') return { command: 'selectAll' }
    if (l === 'c') return { command: 'copy' }
  }
  return null
}

export { modShortcut as shortcutLabel } from '~/lib/keys'
