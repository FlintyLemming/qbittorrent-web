import { describe, expect, it } from 'vitest'
import type { Torrent } from '~/api/types'
import { hasMetadata, selectionFlags, toggleTargets } from '~/pages/torrents/dialogs/selection'

const tor = (p: Partial<Torrent>): Torrent =>
  ({ hash: 'h', state: 'downloading', force_start: false, auto_tmm: false, seq_dl: false, f_l_piece_prio: false, super_seeding: false, progress: 0.5, ...p }) as Torrent

describe('selection flags', () => {
  it('says what every / any torrent of the selection is', () => {
    const f = selectionFlags([tor({ hash: 'a', state: 'stoppedDL', seq_dl: true }), tor({ hash: 'b', force_start: true, seq_dl: true, infohash_v2: 'x' })])
    expect(f).toMatchObject({
      count: 2,
      anyStopped: true,
      allStopped: false,
      anyForced: true,
      allForced: false,
      allSequential: true,
      allFirstLast: false,
      allComplete: false,
      anyMetadata: true,
      anyV2: true,
    })
    expect(selectionFlags([tor({ progress: 1, super_seeding: true })])).toMatchObject({ allComplete: true, allSuperSeeding: true })
    expect(selectionFlags([])).toMatchObject({ count: 0, allStopped: false, allComplete: false })
  })

  it('knows when a torrent has its metadata, on servers with and without has_metadata', () => {
    expect(hasMetadata({ has_metadata: false, state: 'downloading' })).toBe(false)
    expect(hasMetadata({ has_metadata: true, state: 'metaDL' })).toBe(true)
    expect(hasMetadata({ state: 'metaDL' })).toBe(false)
    expect(hasMetadata({ state: 'forcedMetaDL' })).toBe(false)
    expect(hasMetadata({ state: 'stalledDL' })).toBe(true)
  })

  it('flips only the torrents not yet at the target (the toggle endpoints flip each one)', () => {
    const list = [tor({ hash: 'a', seq_dl: true }), tor({ hash: 'b' }), tor({ hash: 'c', f_l_piece_prio: true })]
    expect(toggleTargets(list, 'seq_dl', true)).toEqual(['b', 'c'])
    expect(toggleTargets(list, 'seq_dl', false)).toEqual(['a'])
    expect(toggleTargets(list, 'f_l_piece_prio', true)).toEqual(['a', 'b'])
  })
})
