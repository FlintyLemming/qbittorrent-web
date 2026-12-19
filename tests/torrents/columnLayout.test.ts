import { describe, expect, it } from 'vitest'
import {
  DEFAULT_VISIBLE,
  defaultLayout,
  moveColumn,
  normalizeLayout,
  reorderShown,
  setColumnWidth,
  toggleColumn,
} from '~/pages/torrents/columnLayout'

describe('column layout', () => {
  it('normalises stored layouts: unknown ids and duplicates drop out, the name stays, widths are clamped', () => {
    expect(normalizeLayout(null)).toEqual(defaultLayout())
    expect(normalizeLayout({ visible: ['size', 'bogus', 'size', 'ratio'], widths: { size: 5, ratio: 'x', bogus: 90, eta: 2000 } })).toEqual({
      visible: ['name', 'size', 'ratio'],
      widths: { size: 40, eta: 1200 },
    })
    expect(normalizeLayout({ widths: {} }).visible).toEqual([...DEFAULT_VISIBLE])
  })

  it('shows a column where it belongs by default and hides it again; the name cannot be hidden', () => {
    const l = { visible: ['name', 'progress', 'eta'], widths: {} }
    expect(toggleColumn(l, 'size').visible).toEqual(['name', 'size', 'progress', 'eta'])
    expect(toggleColumn(l, 'infohash_v2').visible).toEqual(['name', 'progress', 'eta', 'infohash_v2'])
    expect(toggleColumn(l, 'eta').visible).toEqual(['name', 'progress'])
    expect(toggleColumn(l, 'name')).toBe(l)
    // It goes after the nearest shown column that precedes it by default, wherever that one was moved.
    expect(toggleColumn({ visible: ['eta', 'name'], widths: {} }, 'state').visible).toEqual(['eta', 'name', 'state'])
    expect(toggleColumn({ visible: ['eta', 'name', 'size'], widths: {} }, 'total_size').visible).toEqual(['eta', 'name', 'size', 'total_size'])
  })

  it('moves a column and leaves the layout alone when nothing moves', () => {
    const l = { visible: ['name', 'size', 'progress'], widths: {} }
    expect(moveColumn(l, 'progress', 0).visible).toEqual(['progress', 'name', 'size'])
    expect(moveColumn(l, 'name', 99).visible).toEqual(['size', 'progress', 'name'])
    expect(moveColumn(l, 'size', 1)).toBe(l)
    expect(moveColumn(l, 'eta', 0)).toBe(l)
  })

  it('reorders the shown columns around ones that are kept but not shown', () => {
    const l = { visible: ['name', 'popularity', 'size', 'eta'], widths: {} }
    expect(reorderShown(l, ['name', 'size', 'eta'], 'eta', 0).visible).toEqual(['eta', 'popularity', 'name', 'size'])
    expect(reorderShown(l, ['name', 'size', 'eta'], 'name', 2).visible).toEqual(['size', 'popularity', 'eta', 'name'])
    expect(reorderShown(l, ['name', 'size', 'eta'], 'size', 1)).toBe(l)
  })

  it('sets widths within bounds', () => {
    const l = defaultLayout()
    expect(setColumnWidth(l, 'size', 10).widths.size).toBe(40)
    const w = setColumnWidth(l, 'size', 133.4)
    expect(w.widths.size).toBe(133)
    expect(setColumnWidth(w, 'size', 133)).toBe(w)
  })
})
