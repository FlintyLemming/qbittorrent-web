import { describe, expect, it, vi } from 'vitest'
import { buildColumns } from '~/pages/torrents/columns'

vi.mock('~/state/sync', async () => {
  const actual = await vi.importActual<typeof import('~/state/sync')>('~/state/sync')
  const { torrent: make } = await import('./fixtures')
  return { ...actual, sync: { ...actual.emptySyncState(), torrents: { aa: make('aa', { state: 'stalledUP' }) } } }
})

describe('buildColumns', () => {
  const cols = buildColumns(() => 0)

  it('starts wide enough for the longest state, ETA and dates', () => {
    expect(cols.state.width).toBe(124)
    expect(cols.eta.width).toBe(96)
    expect(cols.added_on.width).toBe(142)
    expect(cols.completion_on.width).toBe(142)
    expect(cols.seen_complete.width).toBe(142)
  })

  it('titles a state cell with the state, so a clipped one can be read', () => {
    expect(cols.state.cellTitle?.('aa')).toBe('等待做种')
    expect(cols.state.cellTitle?.('gone')).toBeUndefined()
  })
})
