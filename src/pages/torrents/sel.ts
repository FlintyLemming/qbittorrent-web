import { reduceSel, type Sel } from '~/lib/selection'

/**
 * Drops selected rows that left the list (removed, or filtered out). Returns `s` itself when nothing changed, so a
 * refresh that keeps every row does not re-render the selection of every visible row.
 */
export function pruneSel(s: Sel, order: readonly string[], prev?: readonly string[]): Sel {
  if (!s.selected.size && s.anchor === null && s.cursor === null) return s
  const present = new Set(order)
  const intact =
    (s.cursor === null || present.has(s.cursor)) &&
    (s.anchor === null || present.has(s.anchor)) &&
    [...s.selected].every((k) => present.has(k))
  return intact ? s : reduceSel(s, { t: 'prune', prev }, order)
}

/** The hashes a command acts on: the selection, in list order. */
export function selectedInOrder(s: Sel, order: readonly string[]): string[] {
  if (!s.selected.size) return []
  return order.filter((k) => s.selected.has(k))
}

/**
 * Which torrent the details split shows, given the selection, the hashes on screen and the one shown `last`:
 * 1. the cursor row while it is selected (and on screen);
 * 2. else the last one, while it is on screen (Esc, Ctrl+arrows and Ctrl+click leave the details where they were);
 * 3. else the cursor row (after a delete or a filter change the cursor has moved on to the nearest survivor);
 * 4. else the last one, still a torrent but filtered out, rather than an empty panel;
 * 5. else none.
 */
export function detailsTarget(s: Sel, onScreen: ReadonlySet<string>, last: string | null, exists: (hash: string) => boolean): string | null {
  const c = s.cursor
  if (c !== null && s.selected.has(c) && onScreen.has(c)) return c
  if (last !== null && onScreen.has(last)) return last
  if (c !== null && onScreen.has(c)) return c
  if (last !== null && exists(last)) return last
  return null
}
