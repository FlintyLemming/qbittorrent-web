import type { PieceState } from '~/api/types'

/** A stretch of the pieces bar, in device pixels: `state` 1 downloading, 2 downloaded (`alpha` < 1 when partly). */
export interface PieceRun {
  start: number
  end: number
  state: 1 | 2
  alpha: number
}

/** Steps of partial cover, so neighbouring columns of about the same share merge into one rectangle. */
const STEPS = 16

/**
 * Lays `states` over `cols` pixel columns. A column covers one piece or more (or a share of one): it shows "downloading"
 * when any of its pieces is being downloaded, otherwise the downloaded colour at the share of its pieces that are in, so
 * a long torrent on a short bar still reads right. Empty columns are left out (the track shows through).
 */
export function pieceRuns(states: readonly PieceState[], cols: number): PieceRun[] {
  const n = states.length
  const w = Math.floor(cols)
  if (!n || w <= 0) return []
  const runs: PieceRun[] = []
  for (let c = 0; c < w; c++) {
    const lo = Math.min(n - 1, Math.floor((c * n) / w))
    const hi = Math.max(lo + 1, Math.ceil(((c + 1) * n) / w))
    let have = 0
    let busy = false
    for (let i = lo; i < hi; i++) {
      const s = states[i]
      if (s === 1) {
        busy = true
        break
      }
      if (s === 2) have++
    }
    let state: 1 | 2
    let alpha: number
    if (busy) {
      state = 1
      alpha = 1
    } else if (have === 0) continue
    else {
      state = 2
      alpha = Math.max(1, Math.round((have / (hi - lo)) * STEPS)) / STEPS
    }
    const last = runs[runs.length - 1]
    if (last && last.end === c && last.state === state && last.alpha === alpha) last.end = c + 1
    else runs.push({ start: c, end: c + 1, state, alpha })
  }
  return runs
}

/** Counts of pieces per state: [missing, downloading, downloaded]. */
export function pieceCounts(states: readonly PieceState[]): [number, number, number] {
  const out: [number, number, number] = [0, 0, 0]
  for (const s of states) if (s === 0 || s === 1 || s === 2) out[s]++
  return out
}
