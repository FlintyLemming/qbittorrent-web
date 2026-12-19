import { describe, expect, it, vi } from 'vitest'
import { buildColumns, missingColumns, shareActionText, shareModeText } from '~/pages/torrents/columns'
import { torrent } from './fixtures'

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

describe('columns of newer fields', () => {
  it('offers popularity and the share limit columns only when the torrents carry them', () => {
    // 4.6 (Web API 2.9): none of them.
    expect(missingColumns(torrent('a'))).toEqual(['popularity', 'share_limits_mode', 'share_limit_action'])
    expect(missingColumns(undefined)).toEqual(['popularity', 'share_limits_mode', 'share_limit_action'])
    // 5.0 (2.11): popularity. 5.2 (2.12+): the action. 5.3 (2.15.3+): the mode too.
    expect(missingColumns(torrent('a', { popularity: 0 }))).toEqual(['share_limits_mode', 'share_limit_action'])
    expect(missingColumns(torrent('a', { popularity: 0, share_limit_action: 'Default' }))).toEqual(['share_limits_mode'])
    expect(missingColumns(torrent('a', { popularity: 0, share_limit_action: 'Stop', share_limits_mode: 'MatchAll' }))).toEqual([])
  })

  it('words the share limit settings, and keeps a value it does not know', () => {
    expect(shareActionText('Default')).toBe('默认')
    expect(shareActionText('RemoveWithContent')).toBe('删除种子及其内容')
    expect(shareActionText('EnableSuperSeeding')).toBe('启用超级做种')
    expect(shareActionText(undefined)).toBe('—')
    expect(shareActionText('Archive' as never)).toBe('Archive')
    expect(shareModeText('MatchAny')).toBe('符合任一限制')
    expect(shareModeText('MatchAll')).toBe('符合所有限制')
    expect(shareModeText(undefined)).toBe('—')
  })
})
