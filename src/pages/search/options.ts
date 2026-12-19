/** Pure helpers for search plugins: their categories, the scope of a search, sorting and what changed after an update. */
import type { SearchPlugin } from '~/api/types'
import type { SortState } from '~/ui/DataTable'
import { compareText } from './results'

export interface Category {
  id: string
  name: string
}

/** qBittorrent's own category ids, which the page names in the user's language rather than the server's. */
export const KNOWN_CATEGORIES = ['anime', 'books', 'games', 'movies', 'music', 'pictures', 'software', 'tv'] as const
export type KnownCategory = (typeof KNOWN_CATEGORIES)[number]
export const isKnownCategory = (id: string): id is KnownCategory => (KNOWN_CATEGORIES as readonly string[]).includes(id)

/**
 * A plugin's categories without 'all' (the API lists it first for every plugin). Servers before 4.3 sent plain ids
 * instead of `{id, name}` objects: both are read.
 */
export function pluginCategories(p: SearchPlugin): Category[] {
  const raw: unknown = p.supportedCategories
  if (!Array.isArray(raw)) return []
  const out: Category[] = []
  for (const c of raw as unknown[]) {
    let cat: Category | null = null
    if (typeof c === 'string') cat = { id: c, name: c }
    else if (c && typeof c === 'object') {
      const o = c as { id?: unknown; name?: unknown }
      if (typeof o.id === 'string') cat = { id: o.id, name: typeof o.name === 'string' && o.name ? o.name : o.id }
    }
    if (cat && cat.id && cat.id !== 'all' && !out.some((x) => x.id === cat.id)) out.push(cat)
  }
  return out
}

/** The plugins a search with this plugin choice runs: 'all' (disabled ones too, as qBittorrent does), 'enabled', or one. */
export function scopePlugins(list: readonly SearchPlugin[], choice: string): SearchPlugin[] {
  if (choice === 'all') return [...list]
  if (choice === 'enabled') return list.filter((p) => p.enabled)
  return list.filter((p) => p.name === choice)
}

/** Every category the plugins support, each once (the first plugin's name for it wins). */
export function unionCategories(list: readonly SearchPlugin[]): Category[] {
  const seen = new Map<string, Category>()
  for (const p of list) for (const c of pluginCategories(p)) if (!seen.has(c.id)) seen.set(c.id, c)
  return [...seen.values()]
}

export const displayName = (p: SearchPlugin): string => p.fullName || p.name

export type PluginCol = 'name' | 'version' | 'url' | 'enabled' | 'cats'
export const PLUGIN_COLS: readonly PluginCol[] = ['name', 'version', 'url', 'enabled', 'cats']
export const DEFAULT_PLUGIN_SORT: SortState = { col: 'name', desc: false }

/** Sorted copy, ties broken by name. */
export function sortPlugins(list: readonly SearchPlugin[], sort: SortState): SearchPlugin[] {
  const dir = sort.desc ? -1 : 1
  const byName = (a: SearchPlugin, b: SearchPlugin) => compareText(displayName(a), displayName(b)) || compareText(a.name, b.name)
  const key = (p: SearchPlugin): number | string => {
    switch (sort.col) {
      case 'version':
        return p.version
      case 'url':
        return p.url
      case 'enabled':
        return p.enabled ? 1 : 0
      case 'cats':
        return pluginCategories(p).length
      default:
        return ''
    }
  }
  if (!(PLUGIN_COLS as readonly string[]).includes(sort.col) || sort.col === 'name') return [...list].sort((a, b) => dir * byName(a, b))
  return [...list].sort((a, b) => {
    const ka = key(a)
    const kb = key(b)
    const d = typeof ka === 'number' && typeof kb === 'number' ? ka - kb : compareText(String(ka), String(kb))
    return dir * d || byName(a, b)
  })
}

export interface PluginDiff {
  added: string[]
  removed: string[]
  updated: string[]
}

/** What an install or update changed: plugins (by id) that appeared, went, or came back with another version. */
export function pluginDiff(before: readonly SearchPlugin[], after: readonly SearchPlugin[]): PluginDiff {
  const old = new Map(before.map((p) => [p.name, p.version]))
  const now = new Map(after.map((p) => [p.name, p.version]))
  return {
    added: [...now.keys()].filter((n) => !old.has(n)),
    removed: [...old.keys()].filter((n) => !now.has(n)),
    updated: [...now.entries()].filter(([n, v]) => old.has(n) && old.get(n) !== v).map(([n]) => n),
  }
}

/** Names and versions: changes when a plugin is installed, removed or updated (not when it is merely switched on or off). */
export const pluginSignature = (list: readonly SearchPlugin[]): string =>
  list
    .map((p) => `${p.name}@${p.version}`)
    .sort()
    .join('|')
