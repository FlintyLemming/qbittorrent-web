import { describe, expect, it } from 'vitest'
import type { FilePriority, TorrentFile } from '~/api/types'
import {
  allDirs,
  ancestors,
  buildTree,
  checkChange,
  defaultExpanded,
  filesUnder,
  nameProblem,
  normalPriority,
  remapPaths,
  renamedPath,
  sharedPriority,
  visibleRows,
} from '~/pages/torrents/details/filetree'

let next = 0
const file = (name: string, size: number, progress = 0, priority: FilePriority = 1, availability = 1): TorrentFile => ({
  index: next++,
  name,
  size,
  progress,
  priority,
  availability,
  piece_range: [0, 0],
})

function sample() {
  next = 0
  return buildTree([
    file('Show/Season 10/e01.mkv', 400, 1, 1),
    file('Show/Season 2/e01.mkv', 200, 0.5, 6),
    file('Show/Season 2/e02.mkv', 200, 0, 0, -1),
    file('Show/readme.txt', 10, 1, 1),
    file('Show/Season 2/extras/cover.jpg', 50, 0, 7),
  ])
}

describe('buildTree', () => {
  it('nests folders, folders first and names in natural order', () => {
    const tree = sample()
    expect(tree.top).toEqual(['Show'])
    expect(tree.nodes.Show!.children).toEqual(['Show/Season 2', 'Show/Season 10', 'Show/readme.txt'])
    expect(tree.nodes['Show/Season 2']!.children).toEqual(['Show/Season 2/extras', 'Show/Season 2/e01.mkv', 'Show/Season 2/e02.mkv'])
    expect(tree.nodes['Show/Season 2/extras/cover.jpg']).toMatchObject({ depth: 3, dir: false, index: 4, name: 'cover.jpg' })
    expect(tree.nodes['Show/Season 2']).toMatchObject({ depth: 1, dir: true, index: -1 })
  })

  it('sums sizes, weights progress and availability over the wanted files, and remaining skips skipped files', () => {
    const tree = sample()
    const s2 = tree.nodes['Show/Season 2']!
    expect(s2.size).toBe(450)
    // wanted: e01 (200, 0.5) + cover (50, 0) → 100 / 250
    expect(s2.progress).toBeCloseTo(0.4)
    expect(s2.remaining).toBe(100 + 50)
    // e02 is skipped (and has no availability): only e01 and cover count
    expect(s2.availability).toBeCloseTo(1)
    expect(tree.nodes.Show!.size).toBe(860)
    expect(tree.nodes.Show!.remaining).toBe(150)
  })

  it('aggregates priority (mixed) and wanted state (some)', () => {
    const tree = sample()
    expect(tree.nodes['Show/Season 2']!.priority).toBe('mixed')
    expect(tree.nodes['Show/Season 2']!.wanted).toBe('some')
    expect(tree.nodes['Show/Season 10']!.priority).toBe(1)
    expect(tree.nodes['Show/Season 10']!.wanted).toBe('all')
    expect(tree.nodes['Show/Season 2/extras']!.priority).toBe(7)
  })

  it('uses all files for the progress of a folder whose files are all skipped', () => {
    next = 0
    const tree = buildTree([file('a/x', 100, 0.5, 0), file('a/y', 100, 1, 0)])
    expect(tree.nodes.a!.wanted).toBe('none')
    expect(tree.nodes.a!.priority).toBe(0)
    expect(tree.nodes.a!.progress).toBeCloseTo(0.75)
    expect(tree.nodes.a!.remaining).toBe(0)
    expect(tree.nodes.a!.availability).toBe(-1)
  })

  it('handles single-file torrents and an empty list', () => {
    next = 0
    const one = buildTree([file('ubuntu.iso', 5)])
    expect(one.top).toEqual(['ubuntu.iso'])
    expect(one.nodes['ubuntu.iso']!.depth).toBe(0)
    expect(buildTree([])).toEqual({ top: [], nodes: {} })
  })
})

describe('visibleRows', () => {
  it('shows children of open folders only', () => {
    const tree = sample()
    expect(visibleRows(tree, { expanded: new Set() })).toEqual(['Show'])
    expect(visibleRows(tree, { expanded: defaultExpanded(tree) })).toEqual(['Show', 'Show/Season 2', 'Show/Season 10', 'Show/readme.txt'])
    expect(visibleRows(tree, { expanded: new Set(['Show', 'Show/Season 10']) })).toEqual([
      'Show',
      'Show/Season 2',
      'Show/Season 10',
      'Show/Season 10/e01.mkv',
      'Show/readme.txt',
    ])
  })

  it('filters by name, opening the way to each match and keeping a matched folder whole', () => {
    const tree = sample()
    expect(visibleRows(tree, { expanded: new Set(), filter: 'COVER' })).toEqual(['Show', 'Show/Season 2', 'Show/Season 2/extras', 'Show/Season 2/extras/cover.jpg'])
    expect(visibleRows(tree, { expanded: new Set(), filter: 'extras' })).toEqual(['Show', 'Show/Season 2', 'Show/Season 2/extras', 'Show/Season 2/extras/cover.jpg'])
    expect(visibleRows(tree, { expanded: new Set(), filter: 'nothing' })).toEqual([])
  })

  it('sorts each level by a column, folders still first', () => {
    const tree = sample()
    const open = new Set(allDirs(tree))
    const rows = visibleRows(tree, { expanded: open, sort: { col: 'size', desc: true } })
    expect(rows.slice(0, 4)).toEqual(['Show', 'Show/Season 2', 'Show/Season 2/extras', 'Show/Season 2/extras/cover.jpg'])
    expect(rows.indexOf('Show/Season 10')).toBeLessThan(rows.indexOf('Show/readme.txt'))
    const byPrio = visibleRows(tree, { expanded: new Set(['Show', 'Show/Season 2']), sort: { col: 'priority', desc: false } })
    expect(byPrio.filter((p) => p.endsWith('.mkv') && p.startsWith('Show/Season 2/'))).toEqual(['Show/Season 2/e02.mkv', 'Show/Season 2/e01.mkv'])
  })
})

describe('file actions', () => {
  it('collects file indexes under nodes once', () => {
    const tree = sample()
    expect(filesUnder(tree, ['Show/Season 2', 'Show/Season 2/e01.mkv'])).toEqual([1, 2, 4])
    expect(filesUnder(tree, ['nope'])).toEqual([])
  })

  it('checking a folder downloads its skipped files; unchecking skips all wanted ones', () => {
    const tree = sample()
    expect(checkChange(tree, 'Show/Season 2')).toEqual({ ids: [2], priority: 1 })
    expect(checkChange(tree, 'Show/Season 10')).toEqual({ ids: [0], priority: 0 })
    expect(checkChange(tree, 'Show/Season 2/e02.mkv')).toEqual({ ids: [2], priority: 1 })
  })

  it('tells the shared priority of a selection', () => {
    const tree = sample()
    expect(sharedPriority(tree, ['Show/Season 10', 'Show/readme.txt'])).toBe(1)
    expect(sharedPriority(tree, ['Show/Season 10', 'Show/Season 2/e01.mkv'])).toBe('mixed')
    expect(sharedPriority(tree, [])).toBeNull()
  })

  it('validates and applies new names', () => {
    expect(nameProblem('  ')).toBe('details.fl.name_empty')
    expect(nameProblem('a/b')).toBe('details.fl.name_slash')
    expect(nameProblem('a\\b')).toBe('details.fl.name_slash')
    expect(nameProblem('..')).toBe('details.fl.name_dots')
    expect(nameProblem('ok.mkv')).toBeNull()
    expect(renamedPath('Show/Season 2/e01.mkv', ' pilot.mkv ')).toBe('Show/Season 2/pilot.mkv')
    expect(renamedPath('top.iso', 'x.iso')).toBe('x.iso')
  })

  it('moves open folders along with a renamed folder', () => {
    const open = new Set(['Show', 'Show/Season 2', 'Show/Season 2/extras', 'Show/Season 20'])
    expect([...remapPaths(open, 'Show/Season 2', 'Show/S2')].sort()).toEqual(['Show', 'Show/S2', 'Show/S2/extras', 'Show/Season 20'])
    expect(ancestors('a/b/c.txt')).toEqual(['a', 'a/b'])
    expect(ancestors('c.txt')).toEqual([])
  })
})

describe('odd server data', () => {
  it('reads libtorrent in-between priorities as normal, as qBittorrent does', () => {
    expect([0, 1, 2, 4, 5, 6, 7, 9].map(normalPriority)).toEqual([0, 1, 1, 1, 1, 6, 7, 1])
    const tree = buildTree([{ index: 0, name: 'A/x', size: 10, progress: 0, priority: 4 as FilePriority, availability: 1, piece_range: [0, 0] }])
    expect(tree.nodes['A/x']!.priority).toBe(1)
    expect(tree.nodes['A']!.priority).toBe(1)
  })

  it('copes with missing indexes, sizes and progress (no NaN in folder sums)', () => {
    const raw = [
      { name: 'A/x', size: 100, progress: 0.5, priority: 1, availability: 1 },
      { name: 'A/y', priority: 1 },
    ] as unknown as TorrentFile[]
    const tree = buildTree(raw)
    expect(tree.nodes['A/x']!.index).toBe(0)
    expect(tree.nodes['A/y']!.index).toBe(1)
    expect(tree.nodes['A']!.size).toBe(100)
    expect(tree.nodes['A']!.progress).toBeCloseTo(0.5)
    expect(tree.nodes['A']!.remaining).toBe(50)
    expect(tree.nodes['A/y']!.availability).toBe(-1)
  })

  it('keys a renamed root folder and its files by the new paths, the open state following', () => {
    next = 0
    const before = buildTree([file('Root/a.mkv', 1), file('Root/sub/b.mkv', 1)])
    expect(Object.keys(before.nodes).sort()).toEqual(['Root', 'Root/a.mkv', 'Root/sub', 'Root/sub/b.mkv'])
    expect(renamedPath('Root', 'New Root')).toBe('New Root')
    next = 0
    const after = buildTree([file('New Root/a.mkv', 1), file('New Root/sub/b.mkv', 1)])
    const open = remapPaths(new Set(['Root', 'Root/sub']), 'Root', 'New Root')
    expect(visibleRows(after, { expanded: open })).toEqual(['New Root', 'New Root/sub', 'New Root/sub/b.mkv', 'New Root/a.mkv'])
  })
})
