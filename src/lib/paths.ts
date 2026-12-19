import type { Category } from '~/api/types'

/**
 * Paths on the qBittorrent host, which may be Windows ("D:\Downloads") or POSIX ("/data"): the separator is read from
 * the path itself, never from the browser's platform.
 */

export type Sep = '/' | '\\'

/** "\" when the path uses backslashes (or is a bare drive like "C:"), else "/". */
export const sepOf = (path: string): Sep => (!path.includes('/') && (path.includes('\\') || /^[a-z]:$/i.test(path)) ? '\\' : '/')

export const isAbsolute = (path: string): boolean => path.startsWith('/') || path.startsWith('\\\\') || /^[a-z]:[\\/]/i.test(path)

/** Joins a base and a relative path with the base's separator. */
export function joinPath(base: string, rel: string): string {
  if (!base) return rel
  if (!rel) return base
  const sep = sepOf(base)
  const tail = rel.replace(/[\\/]+/g, sep).replace(/^[\\/]+/, '')
  return base.endsWith('/') || base.endsWith('\\') ? base + tail : base + sep + tail
}

/** The folder to list and the part of a name typed after it: "/data/mov" → { dir: "/data/", leaf: "mov" }; null for a relative path. */
export function splitForCompletion(value: string): { dir: string; leaf: string } | null {
  if (!isAbsolute(value)) return null
  const cut = Math.max(value.lastIndexOf('/'), value.lastIndexOf('\\'))
  return { dir: value.slice(0, cut + 1), leaf: value.slice(cut + 1) }
}

/** The last segment of a path ("/a/b/" → "b"). */
export function baseName(path: string): string {
  const parts = path.split(/[\\/]+/).filter(Boolean)
  return parts[parts.length - 1] ?? path
}

/**
 * The entries of `dir` whose name starts with `leaf` (case ignored, since a person types it), as full paths. Folders
 * end in a separator so the next level can be typed or listed at once; files (`folders` false) do not. Entries are what
 * app/getDirectoryContent gives: full paths.
 */
export function completions(entries: readonly string[], dir: string, leaf: string, folders = true): string[] {
  const sep = sepOf(dir)
  const want = leaf.toLowerCase()
  const out: string[] = []
  for (const e of entries) {
    const name = baseName(e)
    if (!name.toLowerCase().startsWith(want)) continue
    const full = isAbsolute(e) ? e.replace(/[\\/]+$/, '') : joinPath(dir, name)
    out.push(folders ? full + sep : full)
  }
  return out.sort((a, b) => a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' }))
}

/** Puts `path` first in a most-recent-first list, without duplicates (trailing separators ignored), at most `max` long. */
export function rememberPath(paths: readonly string[], path: string, max = 8): string[] {
  const norm = (p: string) => p.replace(/[\\/]+$/, '')
  const p = path.trim()
  if (!p) return [...paths].slice(0, max)
  return [p, ...paths.filter((x) => norm(x) !== norm(p))].slice(0, max)
}

/**
 * Where a category's torrents go under automatic management (qBittorrent's Session::categorySavePath): its own save path,
 * resolved against the default one when relative; with none, a folder named after the category in the default path.
 */
export function categorySavePath(category: Pick<Category, 'name' | 'savePath'> | undefined, defaultPath: string): string {
  if (!category) return defaultPath
  const own = category.savePath?.trim() || category.name
  return isAbsolute(own) ? own : joinPath(defaultPath, own)
}

/**
 * The folders torrents are saved in (`paths`), once each (trailing separators ignored) and A–Z, but the one the
 * selection is in (`selected`, its save paths) when it is all in one: what the "set location" submenu offers.
 */
export function otherSavePaths(paths: Iterable<string>, selected: Iterable<string> = []): string[] {
  // A root ("/", "D:\") keeps its separator: "D:" alone would be relative.
  const norm = (p: string) => {
    const full = p.trim()
    const cut = full.replace(/[\\/]+$/, '')
    return !cut || /^[a-z]:$/i.test(cut) ? full : cut
  }
  const here = new Set([...selected].map(norm))
  const skip = here.size === 1 ? [...here][0] : null
  const seen = new Set<string>()
  for (const raw of paths) {
    const p = norm(raw)
    if (p && p !== skip) seen.add(p)
  }
  return [...seen].sort((a, b) => a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' }))
}
