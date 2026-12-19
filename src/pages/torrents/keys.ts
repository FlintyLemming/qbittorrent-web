import { shortcutLetter } from '~/lib/keys'
import type { SelAction } from '~/lib/selection'

/** What a key does in the torrent list (the file list's Explorer rules, plus the torrent commands: F2 renames, Ctrl/⌘+C copies names). */
export type ListCommand = 'open' | 'delete' | 'selectAll' | 'menu' | 'copy' | 'rename'
export type ListKey = { action: SelAction } | { command: ListCommand } | { type: string } | null

export type KeyLike = Pick<KeyboardEvent, 'key' | 'code' | 'ctrlKey' | 'metaKey' | 'shiftKey' | 'altKey' | 'isComposing'>

const letter = (e: KeyLike): string => shortcutLetter(e)

/** `page`: rows per PageUp / PageDown. Returns null for keys the list leaves alone. */
export function listKeymap(e: KeyLike, page = 10): ListKey {
  if (e.isComposing) return null
  const mod = e.ctrlKey || e.metaKey
  const move = (delta: number): ListKey => ({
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
      return { action: e.shiftKey ? { t, extend: true } : { t } }
    }
    case ' ':
      return mod || e.altKey ? null : { action: { t: 'space' } }
    case 'Escape':
      return { action: { t: 'clear' } }
    case 'Enter':
      return mod || e.altKey ? null : { command: 'open' }
    case 'Delete':
      return { command: 'delete' }
    case 'Backspace':
      return e.metaKey ? { command: 'delete' } : null // ⌘⌫ deletes, as in Finder
    case 'ContextMenu':
      return { command: 'menu' }
    case 'F10':
      return e.shiftKey ? { command: 'menu' } : null
    case 'F2':
      return mod || e.altKey || e.shiftKey ? null : { command: 'rename' }
  }
  if (mod) {
    if (e.altKey) return null
    const l = letter(e)
    return l === 'a' ? { command: 'selectAll' } : l === 'c' && !e.shiftKey ? { command: 'copy' } : null
  }
  return !e.altKey && [...e.key].length === 1 ? { type: e.key } : null
}

export { modShortcut as shortcutLabel } from '~/lib/keys'

/**
 * Type-to-find: the next row (after `from`, wrapping) whose name starts with `prefix`, case-insensitively; null when
 * none does. `names` are in display order.
 */
export function findByPrefix(names: readonly string[], prefix: string, from: number): number | null {
  const p = prefix.toLowerCase()
  if (!p || !names.length) return null
  for (let k = 1; k <= names.length; k++) {
    const i = (from + k + names.length) % names.length
    if (names[i]!.toLowerCase().startsWith(p)) return i
  }
  return null
}

/** Letters typed within `gap` ms of each other build one word (Explorer's type-to-find); a pause starts a new one. */
export function createTypeahead(gap = 800, now: () => number = () => Date.now()): (ch: string) => string {
  let word = ''
  let last = Number.NEGATIVE_INFINITY
  return (ch) => {
    const t = now()
    // Typing the same letter again cycles through the rows starting with it.
    word = t - last > gap || word === ch ? ch : word + ch
    last = t
    return word
  }
}
