import type { Category } from '~/api/types'

/** Category names as qBittorrent accepts them (tags: validTagName in ~/lib/torrent), and the tri-state of tags over a selection. */

/**
 * qBittorrent's Session::isValidCategoryName: no backslash, no "/" at either end, no "//" (a "/" separates
 * subcategories), not empty.
 */
export const validCategoryName = (s: string): boolean =>
  s.length > 0 && !s.includes('\\') && !s.startsWith('/') && !s.endsWith('/') && !s.includes('//')

/** One row of a category list: full name, the label to show and the depth to indent it by (subcategories). */
export interface CategoryRow {
  name: string
  label: string
  depth: number
}

/** Categories sorted by name; with subcategories on, "a/b" shows as "b" one step under "a". */
export function categoryRows(categories: readonly Pick<Category, 'name'>[], nested: boolean): CategoryRow[] {
  const sorted = [...categories].sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }))
  return sorted.map((c) => {
    if (!nested) return { name: c.name, label: c.name, depth: 0 }
    const parts = c.name.split('/')
    return { name: c.name, label: parts[parts.length - 1]!, depth: parts.length - 1 }
  })
}

// ---- Tri-state tags ----

/** A tag over the selection: on every torrent, on some, on none. */
export type Tri = 'all' | 'some' | 'none'

/** The state of each tag over the selected torrents' tag lists. */
export function tagStates(tagLists: readonly (readonly string[])[], tags: readonly string[]): Record<string, Tri> {
  const out: Record<string, Tri> = {}
  for (const tag of tags) {
    const n = tagLists.filter((l) => l.includes(tag)).length
    out[tag] = n === 0 ? 'none' : n === tagLists.length ? 'all' : 'some'
  }
  return out
}

/** A click on a tri-state box: on ↔ off, and back to "as it was" for a tag that started on some of the torrents. */
export function nextTri(cur: Tri, initial: Tri): Tri {
  if (cur === 'all') return 'none'
  if (cur === 'none') return initial === 'some' ? 'some' : 'all'
  return 'all'
}

/** What to send: tags to add to every torrent and to remove from every torrent. "some" left as it was changes nothing. */
export function tagChanges(initial: Readonly<Record<string, Tri>>, final: Readonly<Record<string, Tri>>): { add: string[]; remove: string[] } {
  const add: string[] = []
  const remove: string[] = []
  for (const [tag, state] of Object.entries(final)) {
    const was = initial[tag] ?? 'none'
    if (state === was || state === 'some') continue
    if (state === 'all') add.push(tag)
    else remove.push(tag)
  }
  return { add, remove }
}
