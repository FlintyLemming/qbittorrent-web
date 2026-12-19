import type { FilePriority, TorrentFile } from '~/api/types'
import type { DictKey } from '~/i18n'
import type { SortState } from '~/ui/DataTable'

/** A file's priority, or for a folder the one all its files share ('mixed' when they differ). */
export type Prio = FilePriority | 'mixed'

/** Whether a node's files are downloaded: a folder can be partly wanted (its check box shows a dash). */
export type Wanted = 'all' | 'none' | 'some'

/** One file or folder of a torrent's content. Folders sum up their files. */
export interface FileNode {
  /** Full path inside the torrent ("Root/sub/file.ext"): the node's key. */
  path: string
  name: string
  /** 0 for the top level. */
  depth: number
  dir: boolean
  /** The file's index for torrents/filePrio; -1 for a folder. */
  index: number
  /** Every file in it. */
  size: number
  /** Share downloaded of the wanted files (of all files when none is wanted). */
  progress: number
  /** Bytes still to download of the wanted files. */
  remaining: number
  /** Copies in the swarm, weighted by size over the wanted files; -1 unknown. */
  availability: number
  priority: Prio
  wanted: Wanted
  /** Child paths, folders first then by name. */
  children: string[]
}

export interface FileTree {
  /** Top-level paths, folders first then by name. */
  top: string[]
  nodes: Record<string, FileNode>
}

const naturally = (a: string, b: string): number => a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' }) || (a < b ? -1 : a > b ? 1 : 0)

/** Folders first, then names in natural order ("2" before "10"). */
function byKindThenName(nodes: Record<string, FileNode>): (a: string, b: string) => number {
  return (a, b) => {
    const na = nodes[a]!
    const nb = nodes[b]!
    return na.dir !== nb.dir ? (na.dir ? -1 : 1) : naturally(na.name, nb.name)
  }
}

/**
 * A file's priority as the UI knows it: libtorrent's in-between levels (2–5, say from an old resume file or another tool)
 * read as normal, as qBittorrent's own WebUI does; 0 stays "do not download".
 */
export function normalPriority(p: number): FilePriority {
  return p === 0 || p === 6 || p === 7 ? p : 1
}

interface Acc {
  wantedSize: number
  wantedDone: number
  allDone: number
  availSum: number
  availSize: number
}

/** Builds the folder tree from torrents/files, whose names are paths separated by "/". */
export function buildTree(files: readonly TorrentFile[]): FileTree {
  const nodes: Record<string, FileNode> = {}
  const top: string[] = []

  const dirNode = (path: string, name: string, depth: number, parent: string | null): void => {
    if (nodes[path]) return
    nodes[path] = { path, name, depth, dir: true, index: -1, size: 0, progress: 0, remaining: 0, availability: -1, priority: 1, wanted: 'all', children: [] }
    if (parent === null) top.push(path)
    else nodes[parent]!.children.push(path)
  }

  for (const [at, f] of files.entries()) {
    const parts = (f.name ?? '').split('/').filter(Boolean)
    if (!parts.length) continue
    let parent: string | null = null
    for (let i = 0; i < parts.length - 1; i++) {
      const path = parts.slice(0, i + 1).join('/')
      dirNode(path, parts[i]!, i, parent)
      parent = path
    }
    const path = parts.join('/')
    if (nodes[path]) continue // a duplicate path would break the keys; the server never sends one
    const priority = normalPriority(f.priority)
    const wanted = priority !== 0
    const size = Number.isFinite(f.size) && f.size > 0 ? f.size : 0
    const progress = Number.isFinite(f.progress) ? Math.min(1, Math.max(0, f.progress)) : 0
    nodes[path] = {
      path,
      name: parts[parts.length - 1]!,
      depth: parts.length - 1,
      dir: false,
      // Servers before Web API 2.8.2 send no index: the file's place in the list is its id there.
      index: Number.isInteger(f.index) ? f.index : at,
      size,
      progress,
      remaining: wanted ? size * (1 - progress) : 0,
      availability: Number.isFinite(f.availability) ? f.availability : -1,
      priority,
      wanted: wanted ? 'all' : 'none',
      children: [],
    }
    if (parent === null) top.push(path)
    else nodes[parent]!.children.push(path)
  }

  // Folders: totals from their children, deepest first.
  const order = byKindThenName(nodes)
  const sum = (path: string): Acc => {
    const n = nodes[path]!
    if (!n.dir) {
      const wanted = n.priority !== 0
      const known = wanted && n.availability >= 0
      return {
        wantedSize: wanted ? n.size : 0,
        wantedDone: wanted ? n.size * n.progress : 0,
        allDone: n.size * n.progress,
        availSum: known ? n.availability * n.size : 0,
        availSize: known ? n.size : 0,
      }
    }
    const a: Acc = { wantedSize: 0, wantedDone: 0, allDone: 0, availSum: 0, availSize: 0 }
    let prio: Prio | null = null
    let wanted: Wanted | null = null
    n.size = 0
    n.remaining = 0
    for (const c of n.children) {
      const ca = sum(c)
      const cn = nodes[c]!
      a.wantedSize += ca.wantedSize
      a.wantedDone += ca.wantedDone
      a.allDone += ca.allDone
      a.availSum += ca.availSum
      a.availSize += ca.availSize
      n.size += cn.size
      n.remaining += cn.remaining
      prio = prio === null || prio === cn.priority ? cn.priority : 'mixed'
      wanted = wanted === null || wanted === cn.wanted ? cn.wanted : 'some'
    }
    n.children.sort(order)
    n.priority = prio ?? 1
    n.wanted = wanted ?? 'all'
    n.progress = a.wantedSize > 0 ? a.wantedDone / a.wantedSize : n.size > 0 ? a.allDone / n.size : 0
    n.availability = a.availSize > 0 ? a.availSum / a.availSize : -1
    return a
  }
  for (const p of top) sum(p)
  top.sort(order)
  return { top, nodes }
}

/** Every folder path, outermost first. */
export function allDirs(tree: FileTree): string[] {
  const out: string[] = []
  const walk = (paths: readonly string[]) => {
    for (const p of paths) {
      const n = tree.nodes[p]!
      if (!n.dir) continue
      out.push(p)
      walk(n.children)
    }
  }
  walk(tree.top)
  return out
}

/** The folders open on first view: the top level (most torrents have one root folder). */
export const defaultExpanded = (tree: FileTree): Set<string> => new Set(tree.top.filter((p) => tree.nodes[p]!.dir))

export type FileCol = 'name' | 'size' | 'progress' | 'priority' | 'remaining' | 'availability'
export const FILE_COLS: readonly FileCol[] = ['name', 'size', 'progress', 'priority', 'remaining', 'availability']

/** Priority in sort order: skipped, normal, high, maximal, then mixed folders. */
const prioRank = (p: Prio): number => (p === 'mixed' ? 8 : p)

function comparer(tree: FileTree, sort: SortState | undefined): (a: string, b: string) => number {
  const col: FileCol = sort && (FILE_COLS as readonly string[]).includes(sort.col) ? (sort.col as FileCol) : 'name'
  const dir = sort?.desc ? -1 : 1
  return (a, b) => {
    const na = tree.nodes[a]!
    const nb = tree.nodes[b]!
    if (na.dir !== nb.dir) return na.dir ? -1 : 1
    let c = 0
    switch (col) {
      case 'name': c = naturally(na.name, nb.name); break
      case 'size': c = na.size - nb.size; break
      case 'progress': c = na.progress - nb.progress; break
      case 'priority': c = prioRank(na.priority) - prioRank(nb.priority); break
      case 'remaining': c = na.remaining - nb.remaining; break
      case 'availability': c = na.availability - nb.availability; break
    }
    return c * dir || naturally(na.name, nb.name)
  }
}

/**
 * The rows to show, in order: children of open folders, sorted per level (folders first). With a `filter`, only
 * files and folders whose name contains it, their contents and the folders leading to them, all open.
 */
export function visibleRows(tree: FileTree, o: { expanded: ReadonlySet<string>; filter?: string; sort?: SortState }): string[] {
  const q = (o.filter ?? '').trim().toLowerCase()
  const cmp = comparer(tree, o.sort)
  const out: string[] = []
  const sorted = (paths: readonly string[]) => (o.sort ? [...paths].sort(cmp) : paths)

  if (!q) {
    const walk = (paths: readonly string[]) => {
      for (const p of sorted(paths)) {
        out.push(p)
        const n = tree.nodes[p]!
        if (n.dir && o.expanded.has(p)) walk(n.children)
      }
    }
    walk(tree.top)
    return out
  }

  // Which nodes stay: a match keeps its whole subtree; a folder stays when anything below it does.
  const keep = new Set<string>()
  const mark = (p: string, inMatch: boolean): boolean => {
    const n = tree.nodes[p]!
    const hit = inMatch || n.name.toLowerCase().includes(q)
    let any = hit
    for (const c of n.children) if (mark(c, hit)) any = true
    if (any) keep.add(p)
    return any
  }
  for (const p of tree.top) mark(p, false)
  const walk = (paths: readonly string[]) => {
    for (const p of sorted(paths)) {
      if (!keep.has(p)) continue
      out.push(p)
      walk(tree.nodes[p]!.children)
    }
  }
  walk(tree.top)
  return out
}

/** File indexes under the given nodes (a file is its own), each once, ascending. */
export function filesUnder(tree: FileTree, paths: Iterable<string>, pick?: (n: FileNode) => boolean): number[] {
  const out = new Set<number>()
  const walk = (p: string) => {
    const n = tree.nodes[p]
    if (!n) return
    if (n.dir) n.children.forEach(walk)
    else if (!pick || pick(n)) out.add(n.index)
  }
  for (const p of paths) walk(p)
  return [...out].sort((a, b) => a - b)
}

/**
 * The files a check box click changes: checking downloads the skipped files at normal priority (the others keep theirs),
 * unchecking skips every file. A folder that is partly wanted gets checked.
 */
export function checkChange(tree: FileTree, path: string): { ids: number[]; priority: FilePriority } {
  const n = tree.nodes[path]
  if (!n) return { ids: [], priority: 1 }
  return n.wanted === 'all'
    ? { ids: filesUnder(tree, [path], (f) => f.priority !== 0), priority: 0 }
    : { ids: filesUnder(tree, [path], (f) => f.priority === 0), priority: 1 }
}

/** What priority a set of nodes shares, for a menu's check mark ('mixed' when they differ, null for none). */
export function sharedPriority(tree: FileTree, paths: Iterable<string>): Prio | null {
  let p: Prio | null = null
  for (const path of paths) {
    const n = tree.nodes[path]
    if (!n) continue
    if (p === null) p = n.priority
    else if (p !== n.priority) return 'mixed'
  }
  return p
}

/** Why a new file or folder name cannot be used, or null when it can. */
export function nameProblem(name: string): DictKey | null {
  const s = name.trim()
  if (!s) return 'details.fl.name_empty'
  if (/[/\\]/.test(s)) return 'details.fl.name_slash'
  if (s === '.' || s === '..') return 'details.fl.name_dots'
  return null
}

/** The path of `path` renamed to `name` in the same folder. */
export function renamedPath(path: string, name: string): string {
  const i = path.lastIndexOf('/')
  return (i < 0 ? '' : path.slice(0, i + 1)) + name.trim()
}

/** Open folders after `from` was renamed to `to`: it and everything below it move along. */
export function remapPaths(paths: ReadonlySet<string>, from: string, to: string): Set<string> {
  const out = new Set<string>()
  for (const p of paths) out.add(p === from ? to : p.startsWith(from + '/') ? to + p.slice(from.length) : p)
  return out
}

/** The folders leading to `path` ("a/b/c.txt" → "a", "a/b"). */
export function ancestors(path: string): string[] {
  const parts = path.split('/')
  return parts.slice(0, -1).map((_, i) => parts.slice(0, i + 1).join('/'))
}
