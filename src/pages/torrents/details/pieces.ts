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

/**
 * Lays piece availabilities (peers that have each piece, torrents/pieceAvailability) over `cols` pixel columns, as
 * qBittorrent's availability bar: each column takes the average of the pieces under it (weighted by how much of each it
 * covers), shown as a share of the best-covered piece. A piece some peer has never fades out completely; one no peer
 * has leaves the track showing.
 */
export function availabilityRuns(values: readonly number[], cols: number): PieceRun[] {
  const n = values.length
  const w = Math.floor(cols)
  if (!n || w <= 0) return []
  let max = 0
  for (const v of values) if (v > max) max = v
  if (!(max > 0)) return []
  const runs: PieceRun[] = []
  for (let c = 0; c < w; c++) {
    const from = (c * n) / w
    const to = ((c + 1) * n) / w
    let sum = 0
    let weight = 0
    for (let p = Math.floor(from); p < Math.ceil(to); p++) {
      const part = Math.min(p + 1, to) - Math.max(p, from)
      if (part <= 0) continue
      const v = values[p] ?? 0
      sum += (Number.isFinite(v) && v > 0 ? v : 0) * part
      weight += part
    }
    const avg = weight > 0 ? sum / weight : 0
    if (avg <= 0) continue
    const alpha = Math.max(1, Math.round((avg / max) * STEPS)) / STEPS
    const last = runs[runs.length - 1]
    if (last && last.end === c && last.alpha === alpha) last.end = c + 1
    else runs.push({ start: c, end: c + 1, state: 2, alpha })
  }
  return runs
}

/** The average number of copies, as qBittorrent shows it next to the bar ("1.234"); '' when unknown (-1). */
export const availabilityText = (n: number | undefined): string => (n !== undefined && Number.isFinite(n) && n >= 0 ? n.toFixed(3) : '')
