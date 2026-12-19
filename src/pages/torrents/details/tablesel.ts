import { shortcutLetter } from '~/lib/keys'
import { createEffect, createMemo, createSignal, on, type Accessor } from 'solid-js'
import { emptySel, pointerAction, reduceSel, type Sel, type SelAction } from '~/lib/selection'
import type { VirtualListApi } from '~/ui/VirtualList'

type Keys = Pick<KeyboardEvent, 'key' | 'shiftKey' | 'ctrlKey' | 'metaKey' | 'altKey'> & { code?: string }

export { shortcutLetter } from '~/lib/keys'

/** Ctrl/⌘ with the letter `l` (lower case), no Shift or Alt: the copy shortcut of a table. */
export const isModLetter = (e: Keys, l: string): boolean =>
  (e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && shortcutLetter(e) === l

export { modShortcut as shortcutLabel } from '~/lib/keys'

/** The selection change a key makes in a table (`page` rows for Page Up / Down), or null when it makes none. */
export function keySelAction(e: Keys, page = 10): SelAction | null {
  if (e.altKey) return null
  const mod = e.ctrlKey || e.metaKey
  switch (e.key) {
    case 'ArrowDown':
      return { t: 'move', delta: 1, extend: e.shiftKey, keep: mod && !e.shiftKey }
    case 'ArrowUp':
      return { t: 'move', delta: -1, extend: e.shiftKey, keep: mod && !e.shiftKey }
    case 'PageDown':
      return { t: 'move', delta: page, extend: e.shiftKey }
    case 'PageUp':
      return { t: 'move', delta: -page, extend: e.shiftKey }
    case 'Home':
      return { t: 'home', extend: e.shiftKey }
    case 'End':
      return { t: 'end', extend: e.shiftKey }
    case ' ':
      return { t: 'space' }
    case 'Escape':
      return { t: 'clear' }
    default:
      return mod && shortcutLetter(e) === 'a' ? { t: 'all' } : null
  }
}

/** Is this the keyboard's way to open a context menu (the Menu key or Shift+F10)? */
export const isMenuKey = (e: Pick<KeyboardEvent, 'key' | 'shiftKey'>): boolean => e.key === 'ContextMenu' || (e.key === 'F10' && e.shiftKey)

/** Inside a control of a row (check box, select, arrow): the row's own selection handling leaves those presses alone. */
export const inControl = (e: Event): boolean => !!(e.target as Element | null)?.closest?.('.td-ctl')

export interface TableSel {
  sel: Accessor<Sel>
  selected: (key: string) => boolean
  cursor: () => string | null
  /** Selected keys in display order. */
  keys: Accessor<string[]>
  dispatch: (a: SelAction) => void
  /** Arrow keys moved the cursor: the table shows its ring. */
  kbd: Accessor<boolean>
  ref: (api: VirtualListApi) => void
  onRowMouseDown: (e: MouseEvent, key: string) => void
  /** Right click: a row outside the selection becomes the selection. */
  onRowContextMenu: (e: MouseEvent, key: string) => void
  /** Handles the selection keys; true when it did (the caller then stops there). */
  onKeyDown: (e: KeyboardEvent) => boolean
  /** Brings a row into view (after a keyboard move). */
  reveal: (key: string | null) => void
}

/** Explorer-style selection over a table's row keys, pruned as rows come and go. */
export function createTableSel(order: Accessor<readonly string[]>): TableSel {
  const [sel, setSel] = createSignal<Sel>(emptySel)
  const [kbd, setKbd] = createSignal(false)
  let api: VirtualListApi | undefined
  let prev: readonly string[] = []

  createEffect(
    on(order, (o) => {
      setSel((s) => (s.selected.size || s.cursor !== null ? reduceSel(s, { t: 'prune', prev }, o) : s))
      prev = o
    }),
  )

  const dispatch = (a: SelAction) => setSel((s) => reduceSel(s, a, order()))
  const keys = createMemo(() => {
    const s = sel().selected
    return s.size ? order().filter((k) => s.has(k)) : []
  })
  const reveal = (key: string | null) => {
    if (key === null) return
    const i = order().indexOf(key)
    if (i >= 0) api?.scrollToIndex(i)
  }

  return {
    sel,
    selected: (key) => sel().selected.has(key),
    cursor: () => sel().cursor,
    keys,
    dispatch,
    kbd,
    ref: (a) => (api = a),
    onRowMouseDown(e, key) {
      setKbd(false)
      if (e.button !== 0 || inControl(e)) return
      if (e.shiftKey) e.preventDefault() // no text selection across the range
      dispatch(pointerAction(e, key))
    },
    onRowContextMenu(_e, key) {
      setKbd(false)
      if (!sel().selected.has(key)) dispatch({ t: 'click', name: key })
    },
    onKeyDown(e) {
      const a = keySelAction(e)
      if (!a) return false
      e.preventDefault()
      setKbd(true)
      dispatch(a)
      reveal(sel().cursor)
      return true
    },
    reveal,
  }
}

/** Arrays with the same items in the same order: a memo keeps its old array, so a table is not redrawn for nothing. */
export const sameList = <T>(a: readonly T[], b: readonly T[]): boolean => a.length === b.length && a.every((x, i) => x === b[i])
