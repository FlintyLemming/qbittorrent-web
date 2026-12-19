import type { Torrent } from '~/api/types'
import { isErrored, isStopped } from '~/lib/torrent'

/** Has the torrent its metadata (files, pieces)? Servers before has_metadata existed: not while fetching it. */
export const hasMetadata = (t: Pick<Torrent, 'has_metadata' | 'state'>): boolean =>
  t.has_metadata ?? (t.state !== 'metaDL' && t.state !== 'forcedMetaDL')

/** Has it all it wants (qBittorrent's WebUI tests progress === 1 for the seeding-only items). */
export const isComplete = (t: Pick<Torrent, 'progress'>): boolean => t.progress >= 1

type Fields = Pick<
  Torrent,
  'hash' | 'state' | 'force_start' | 'auto_tmm' | 'seq_dl' | 'f_l_piece_prio' | 'super_seeding' | 'progress' | 'has_metadata' | 'infohash_v2'
>

/** What a selection's context menu shows and checks, as qBittorrent's own menu decides it. */
export interface SelectionFlags {
  count: number
  anyStopped: boolean
  allStopped: boolean
  /** Errored or missing files: Start clears the error and tries again. */
  anyErrored: boolean
  anyForced: boolean
  allForced: boolean
  allAuto: boolean
  allSequential: boolean
  allFirstLast: boolean
  allSuperSeeding: boolean
  /** Every torrent is complete: super seeding instead of the download-order items. */
  allComplete: boolean
  anyMetadata: boolean
  anyV2: boolean
}

export function selectionFlags(list: readonly Fields[]): SelectionFlags {
  const all = (f: (t: Fields) => boolean) => list.length > 0 && list.every(f)
  const any = (f: (t: Fields) => boolean) => list.some(f)
  return {
    count: list.length,
    anyStopped: any((t) => isStopped(t.state)),
    allStopped: all((t) => isStopped(t.state)),
    anyErrored: any((t) => isErrored(t.state)),
    anyForced: any((t) => t.force_start),
    allForced: all((t) => t.force_start),
    allAuto: all((t) => t.auto_tmm),
    allSequential: all((t) => t.seq_dl),
    allFirstLast: all((t) => t.f_l_piece_prio),
    allSuperSeeding: all((t) => t.super_seeding),
    allComplete: all(isComplete),
    anyMetadata: any(hasMetadata),
    anyV2: any((t) => !!t.infohash_v2),
  }
}

/**
 * The hashes to send to a toggle endpoint (toggleSequentialDownload, toggleFirstLastPiecePrio flip each torrent's own
 * setting) so that every torrent ends up at `target`: a mixed selection must not flip the ones already there.
 */
export function toggleTargets(list: readonly Fields[], key: 'seq_dl' | 'f_l_piece_prio', target: boolean): string[] {
  return list.filter((t) => t[key] !== target).map((t) => t.hash)
}
