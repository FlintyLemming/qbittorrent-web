import type { JSX } from 'solid-js'
import type { ShareLimitAction, ShareLimitsMode, Torrent } from '~/api/types'
import { t, type DictKey } from '~/i18n'
import {
  formatDate,
  formatDuration,
  formatLimit,
  formatPeers,
  formatRatio,
  formatSize,
  MAX_RATIO,
} from '~/lib/format'
import { trackerHost, tagList } from '~/lib/torrent'
import { durationLabels } from '~/lib/units'
import type { Column } from '~/ui/DataTable'
import { etaText, NameCell, ProgressCell, speedText, stateLabel, StateCell, TagChips, tor } from './cells'
import { COLUMN_IDS, type ColumnId } from './columnLayout'
import { when } from './sorting'

/** A table column over torrent hashes, with what the chooser and the sort need besides DataTable's fields. */
export interface TorrentColumn extends Column<string> {
  id: ColumnId
  /** Name in the column chooser (the header may be shorter, like "#"). */
  fullLabel: string
  /** First header click sorts descending (sizes, speeds, dates: the big or recent ones are what you look for). */
  descFirst?: boolean
}

interface Spec {
  width: number
  align?: 'right' | 'center'
  muted?: boolean
  grow?: boolean
  descFirst?: boolean
  /** Header text when shorter than the full name. */
  short?: DictKey
  class?: string
  render: (h: string) => JSX.Element
  title?: (h: string) => string | undefined
}

const size = (pick: (h: string) => number | undefined) => (h: string) => <>{formatSize(pick(h) ?? -1)}</>
const date = (pick: (h: string) => number | undefined) => (h: string) => <>{formatDate(Math.max(0, when(pick(h))))}</>
const ratioLimit = (v: number | undefined): string => {
  if (v === undefined) return '—'
  if (v === -2) return t('torrents.limit_global')
  if (v < 0 || v >= MAX_RATIO) return '∞'
  return v.toFixed(2)
}
const durationText = (s: number | undefined): string => (s === undefined || s < 0 ? '—' : formatDuration(s, durationLabels()))

const MODE_LABEL: Record<ShareLimitsMode, DictKey> = {
  Default: 'torrents.share_default',
  MatchAny: 'torrents.share_mode_any',
  MatchAll: 'torrents.share_mode_all',
}
const ACTION_LABEL: Record<ShareLimitAction, DictKey> = {
  Default: 'torrents.share_default',
  Stop: 'torrents.share_action_stop',
  Remove: 'torrents.share_action_remove',
  RemoveWithContent: 'torrents.share_action_remove_content',
  EnableSuperSeeding: 'torrents.share_action_super_seeding',
}
/** A share limit setting in words; a value this version does not know shows as the server sent it. */
export const shareModeText = (v: ShareLimitsMode | undefined): string => (v ? (MODE_LABEL[v] ? t(MODE_LABEL[v]) : v) : '—')
export const shareActionText = (v: ShareLimitAction | undefined): string => (v ? (ACTION_LABEL[v] ? t(ACTION_LABEL[v]) : v) : '—')

/**
 * Columns of fields only newer servers send: popularity (Web API 2.11), the share limit action (2.12) and mode (2.15.3).
 * The ones the torrents do not carry (`sample`: any torrent, they all have the same fields) are not offered.
 */
const OPTIONAL_FIELD = {
  popularity: 'popularity',
  share_limits_mode: 'share_limits_mode',
  share_limit_action: 'share_limit_action',
} as const satisfies Partial<Record<ColumnId, keyof Torrent>>

export function missingColumns(sample: Torrent | undefined): ColumnId[] {
  return (Object.keys(OPTIONAL_FIELD) as (keyof typeof OPTIONAL_FIELD)[]).filter((id) => sample?.[OPTIONAL_FIELD[id]] === undefined)
}

/** "5分 前": time since the torrent last moved data. */
function Ago(props: { hash: string; now: () => number }) {
  const at = () => when(tor(props.hash)?.last_activity)
  return <>{at() > 0 ? t('torrents.ago', { d: durationText(Math.max(0, props.now() - at())) }) : '—'}</>
}

/**
 * Every column. `now` is a coarse clock (seconds) for "last activity … ago"; it ticks with the refreshes, so those cells
 * stay current without a timer of their own.
 */
function specs(now: () => number): Record<ColumnId, Spec> {
  return {
    name: { width: 220, grow: true, class: 'ft-nm tp-nmc', render: (h) => <NameCell hash={h} />, title: (h) => tor(h)?.name },
    size: { width: 88, align: 'right', muted: true, descFirst: true, render: size((h) => tor(h)?.size) },
    total_size: { width: 88, align: 'right', muted: true, descFirst: true, render: size((h) => tor(h)?.total_size) },
    progress: { width: 132, descFirst: true, render: (h) => <ProgressCell hash={h} /> },
    state: { width: 124, render: (h) => <StateCell hash={h} />, title: (h) => stateLabel(tor(h)) || undefined },
    num_seeds: {
      width: 80,
      align: 'right',
      muted: true,
      descFirst: true,
      render: (h) => <>{formatPeers(tor(h)?.num_seeds ?? 0, tor(h)?.num_complete ?? -1)}</>,
    },
    num_leechs: {
      width: 80,
      align: 'right',
      muted: true,
      descFirst: true,
      render: (h) => <>{formatPeers(tor(h)?.num_leechs ?? 0, tor(h)?.num_incomplete ?? -1)}</>,
    },
    dlspeed: { width: 96, align: 'right', muted: true, descFirst: true, render: (h) => <>{speedText(tor(h)?.dlspeed)}</> },
    upspeed: { width: 96, align: 'right', muted: true, descFirst: true, render: (h) => <>{speedText(tor(h)?.upspeed)}</> },
    eta: { width: 96, align: 'right', muted: true, render: (h) => <>{etaText(tor(h))}</> },
    ratio: { width: 60, align: 'right', muted: true, descFirst: true, render: (h) => <>{formatRatio(tor(h)?.ratio ?? -1)}</> },
    category: { width: 96, render: (h) => <>{tor(h)?.category ?? ''}</>, title: (h) => tor(h)?.category || undefined },
    tags: { width: 110, render: (h) => <TagChips hash={h} />, title: (h) => tagList(tor(h)?.tags).join(', ') || undefined },
    added_on: { width: 142, muted: true, descFirst: true, render: date((h) => tor(h)?.added_on) },
    completion_on: { width: 142, muted: true, descFirst: true, render: date((h) => tor(h)?.completion_on) },
    tracker: { width: 150, render: (h) => <>{trackerHost(tor(h)?.tracker ?? '')}</>, title: (h) => tor(h)?.tracker || undefined },
    dl_limit: { width: 92, align: 'right', muted: true, render: (h) => <>{formatLimit(tor(h)?.dl_limit ?? 0)}</> },
    up_limit: { width: 92, align: 'right', muted: true, render: (h) => <>{formatLimit(tor(h)?.up_limit ?? 0)}</> },
    downloaded: { width: 92, align: 'right', muted: true, descFirst: true, render: size((h) => tor(h)?.downloaded) },
    uploaded: { width: 92, align: 'right', muted: true, descFirst: true, render: size((h) => tor(h)?.uploaded) },
    downloaded_session: { width: 110, align: 'right', muted: true, descFirst: true, render: size((h) => tor(h)?.downloaded_session) },
    uploaded_session: { width: 110, align: 'right', muted: true, descFirst: true, render: size((h) => tor(h)?.uploaded_session) },
    amount_left: { width: 92, align: 'right', muted: true, descFirst: true, render: size((h) => tor(h)?.amount_left) },
    time_active: { width: 100, align: 'right', muted: true, descFirst: true, render: (h) => <>{durationText(tor(h)?.time_active)}</> },
    save_path: { width: 200, muted: true, render: (h) => <>{tor(h)?.save_path ?? ''}</>, title: (h) => tor(h)?.save_path || undefined },
    completed: { width: 92, align: 'right', muted: true, descFirst: true, render: size((h) => tor(h)?.completed) },
    ratio_limit: { width: 84, align: 'right', muted: true, render: (h) => <>{ratioLimit(tor(h)?.ratio_limit)}</> },
    share_limits_mode: { width: 110, muted: true, render: (h) => <>{shareModeText(tor(h)?.share_limits_mode)}</> },
    share_limit_action: {
      width: 130,
      muted: true,
      render: (h) => <>{shareActionText(tor(h)?.share_limit_action)}</>,
      title: (h) => (tor(h)?.share_limit_action ? shareActionText(tor(h)!.share_limit_action) : undefined),
    },
    seen_complete: { width: 142, muted: true, descFirst: true, render: date((h) => tor(h)?.seen_complete) },
    last_activity: {
      width: 110,
      align: 'right',
      muted: true,
      descFirst: true,
      render: (h) => <Ago hash={h} now={now} />,
      title: (h) => (when(tor(h)?.last_activity) > 0 ? formatDate(tor(h)!.last_activity) : undefined),
    },
    availability: {
      width: 84,
      align: 'right',
      muted: true,
      descFirst: true,
      render: (h) => <>{(tor(h)?.availability ?? -1) < 0 ? '—' : tor(h)!.availability.toFixed(3)}</>,
    },
    priority: {
      width: 52,
      align: 'right',
      muted: true,
      short: 'torrents.col_priority_short',
      render: (h) => <>{(tor(h)?.priority ?? 0) > 0 ? String(tor(h)!.priority) : '*'}</>,
    },
    popularity: {
      width: 84,
      align: 'right',
      muted: true,
      descFirst: true,
      render: (h) => <>{tor(h)?.popularity === undefined ? '—' : formatRatio(tor(h)!.popularity!)}</>,
    },
    reannounce: { width: 96, align: 'right', muted: true, render: (h) => <>{durationText(tor(h)?.reannounce)}</> },
    infohash_v1: { width: 300, muted: true, class: 'tp-mono', render: (h) => <>{tor(h)?.infohash_v1 || '—'}</>, title: (h) => tor(h)?.infohash_v1 || undefined },
    infohash_v2: { width: 300, muted: true, class: 'tp-mono', render: (h) => <>{tor(h)?.infohash_v2 || '—'}</>, title: (h) => tor(h)?.infohash_v2 || undefined },
  }
}

/** Builds the columns (labels in the current language). Call inside a memo: labels follow the locale. */
export function buildColumns(now: () => number): Record<ColumnId, TorrentColumn> {
  const all = specs(now)
  const out = {} as Record<ColumnId, TorrentColumn>
  for (const id of COLUMN_IDS) {
    const s = all[id]
    const full = t(`torrents.col_${id}` as DictKey)
    out[id] = {
      id,
      label: s.short ? t(s.short) : full,
      title: full,
      fullLabel: full,
      width: s.width,
      grow: s.grow,
      align: s.align,
      muted: s.muted,
      sortable: true,
      descFirst: s.descFirst,
      class: s.class,
      render: s.render,
      cellTitle: s.title,
    }
  }
  return out
}
