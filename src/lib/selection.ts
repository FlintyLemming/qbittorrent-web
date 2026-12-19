/**
 * Explorer-style selection over a list of unique names in display order.
 * `anchor` is where Shift ranges start; `cursor` is the keyboard focus row.
 */
export interface Sel {
  selected: ReadonlySet<string>
  anchor: string | null
  cursor: string | null
}

export const emptySel: Sel = { selected: new Set(), anchor: null, cursor: null }

export type SelAction =
  | { t: 'click'; name: string }
  | { t: 'toggle'; name: string }
  | { t: 'range'; name: string }
  | { t: 'move'; delta: number; extend?: boolean; keep?: boolean }
  | { t: 'home' | 'end'; extend?: boolean }
  | { t: 'space' }
  | { t: 'all' }
  | { t: 'clear' }
  /** Drops names that left the list. `prev` (the order before) lets a cursor whose item is gone land on its nearest survivor. */
  | { t: 'prune'; prev?: readonly string[] }

const only = (name: string): Sel => ({ selected: new Set([name]), anchor: name, cursor: name })

function span(order: readonly string[], from: string, to: string): Set<string> {
  let i = order.indexOf(from)
  let j = order.indexOf(to)
  if (i < 0) i = j
  if (i > j) [i, j] = [j, i]
  return new Set(order.slice(i, j + 1))
}

/** Moves the cursor to `order[i]`: plain moves select it, `extend` grows a range from the anchor, `keep` leaves the selection. */
function moveTo(s: Sel, order: readonly string[], i: number, extend?: boolean, keep?: boolean): Sel {
  const name = order[i]!
  if (extend) {
    const anchor = s.anchor ?? s.cursor ?? name
    return { selected: span(order, anchor, name), anchor, cursor: name }
  }
  if (keep) return { ...s, cursor: name }
  return only(name)
}

export function reduceSel(s: Sel, a: SelAction, order: readonly string[]): Sel {
  switch (a.t) {
    case 'click':
      return only(a.name)
    case 'toggle': {
      const selected = new Set(s.selected)
      if (!selected.delete(a.name)) selected.add(a.name)
      return { selected, anchor: a.name, cursor: a.name }
    }
    case 'range': {
      const anchor = s.anchor ?? s.cursor
      if (anchor === null || !order.includes(anchor)) return only(a.name)
      return { selected: span(order, anchor, a.name), anchor, cursor: a.name }
    }
    case 'move': {
      if (!order.length) return s
      const at = s.cursor === null ? -1 : order.indexOf(s.cursor)
      // Without a cursor the first key press lands on the first item.
      const i = at < 0 ? 0 : Math.min(order.length - 1, Math.max(0, at + a.delta))
      return moveTo(s, order, i, a.extend, a.keep)
    }
    case 'home':
    case 'end':
      if (!order.length) return s
      return moveTo(s, order, a.t === 'home' ? 0 : order.length - 1, a.extend)
    case 'space': {
      if (s.cursor === null || !order.includes(s.cursor)) return s
      const selected = new Set(s.selected)
      if (!selected.delete(s.cursor)) selected.add(s.cursor)
      return { ...s, selected, anchor: s.cursor }
    }
    case 'all':
      return { ...s, selected: new Set(order) }
    case 'clear':
      return { selected: new Set(), anchor: null, cursor: s.cursor }
    case 'prune': {
      const present = new Set(order)
      const keep = (n: string | null) => (n !== null && present.has(n) ? n : null)
      let cursor = keep(s.cursor)
      if (cursor === null && s.cursor !== null && a.prev) {
        const i = a.prev.indexOf(s.cursor)
        cursor = a.prev.slice(i + 1).find((n) => present.has(n)) ?? a.prev.slice(0, Math.max(0, i)).reverse().find((n) => present.has(n)) ?? null
      }
      return { selected: new Set([...s.selected].filter((n) => present.has(n))), anchor: keep(s.anchor), cursor }
    }
  }
}

/** Mouse click on an item: Shift → range, Ctrl/⌘ → toggle, otherwise select only it. */
export function pointerAction(e: Pick<MouseEvent, 'shiftKey' | 'ctrlKey' | 'metaKey'>, name: string): SelAction {
  if (e.shiftKey) return { t: 'range', name }
  if (e.ctrlKey || e.metaKey) return { t: 'toggle', name }
  return { t: 'click', name }
}

export interface SelSummary {
  total: number
  selected: number
  all: boolean
  some: boolean
}

/** Counts how many items in `order` are currently selected; `all` is false when `order` is empty. */
export function selSummary(selected: ReadonlySet<string>, order: readonly string[]): SelSummary {
  const total = order.length
  let count = 0
  if (total && selected.size) for (const n of order) if (selected.has(n)) count++
  return { total, selected: count, all: total > 0 && count === total, some: count > 0 && count < total }
}
