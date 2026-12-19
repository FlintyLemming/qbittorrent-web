import { lowerBound, type LogRow } from './buffer'

/** The view shows its last row, give or take `slack` px (sub-pixel scroll positions never quite reach the end). */
export function atBottom(scrollTop: number, clientHeight: number, scrollHeight: number, slack = 4): boolean {
  return scrollHeight - scrollTop - clientHeight <= slack
}

/** The row at the top of the view: its id and how far (px) the view has scrolled into it. */
export interface ScrollAnchor {
  id: number
  offset: number
}

export function anchorAt(rows: readonly LogRow[], scrollTop: number, rowH: number): ScrollAnchor | null {
  const i = Math.max(0, Math.floor(scrollTop / rowH))
  const r = rows[i]
  return r ? { id: r.id, offset: scrollTop - i * rowH } : null
}

/**
 * Where to scroll after the rows changed (old ones trimmed off the top, a filter switched) so that the entry that was
 * at the top stays there, or the first one after it when it went away. Null when the view is already right.
 */
export function anchoredScrollTop(rows: readonly LogRow[], anchor: ScrollAnchor, rowH: number, scrollTop: number): number | null {
  if (!rows.length) return null
  const i = Math.min(lowerBound(rows, anchor.id), rows.length - 1)
  // The offset was measured with the rows' height then, which may have changed since.
  const top = i * rowH + (rows[i]!.id === anchor.id ? Math.min(anchor.offset, rowH - 1) : 0)
  return Math.abs(top - scrollTop) < 1 ? null : top
}
