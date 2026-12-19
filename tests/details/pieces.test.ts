import { describe, expect, it } from 'vitest'
import type { PieceState } from '~/api/types'
import { pieceCounts, pieceRuns } from '~/pages/torrents/details/pieces'

describe('pieceRuns', () => {
  it('stretches a few pieces over many columns and merges equal neighbours', () => {
    const runs = pieceRuns([2, 0, 1, 2], 8)
    expect(runs).toEqual([
      { start: 0, end: 2, state: 2, alpha: 1 },
      { start: 4, end: 6, state: 1, alpha: 1 },
      { start: 6, end: 8, state: 2, alpha: 1 },
    ])
  })

  it('folds many pieces into a column: any downloading wins, else the share downloaded', () => {
    const states: PieceState[] = [2, 2, 2, 2, 2, 0, 0, 0, 1, 0, 0, 0]
    // 3 columns of 4 pieces: full, a quarter, downloading
    expect(pieceRuns(states, 3)).toEqual([
      { start: 0, end: 1, state: 2, alpha: 1 },
      { start: 1, end: 2, state: 2, alpha: 0.25 },
      { start: 2, end: 3, state: 1, alpha: 1 },
    ])
  })

  it('leaves empty columns out and copes with nothing to draw', () => {
    expect(pieceRuns([0, 0, 0], 10)).toEqual([])
    expect(pieceRuns([], 10)).toEqual([])
    expect(pieceRuns([2], 0)).toEqual([])
  })

  it('covers every column exactly once for a fully downloaded torrent', () => {
    const states = Array.from({ length: 1000 }, () => 2 as PieceState)
    expect(pieceRuns(states, 333)).toEqual([{ start: 0, end: 333, state: 2, alpha: 1 }])
  })

  it('counts pieces per state', () => {
    expect(pieceCounts([0, 1, 2, 2])).toEqual([1, 1, 2])
  })
})
