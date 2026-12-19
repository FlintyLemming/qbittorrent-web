import { For } from 'solid-js'
import type { Torrent } from '~/api/types'
import { t, type DictKey } from '~/i18n'
import { formatEta, formatPercent, formatSpeed, MAX_ETA } from '~/lib/format'
import { stateInfo, tagList } from '~/lib/torrent'
import { durationLabels } from '~/lib/units'
import { sync } from '~/state/sync'
import { ProgressBar } from '~/ui/Feedback'
import { Icon } from '~/ui/Icon'
import { barTone, stateView } from './stateView'

/**
 * Cells of the torrent table. Each takes the row's hash and reads its fields off the live store inside JSX, so a
 * refresh that changes a torrent's speed updates that text alone, not the row.
 */
export const tor = (hash: string): Torrent | undefined => sync.torrents[hash]

export const stateLabel = (x: Torrent | undefined): string => (x ? t(`state.${stateInfo(x.state).key}` as DictKey) : '')

/**
 * ETA: ∞ while it cannot finish. A finished torrent has nothing to wait for (a dash), unless a share limit will stop it:
 * qBittorrent then counts down to that.
 */
export function etaText(x: Torrent | undefined): string {
  if (!x) return '—'
  if (x.progress >= 1 && !(x.eta >= 0 && x.eta < MAX_ETA)) return '—'
  return formatEta(x.eta, durationLabels())
}

/** A speed, or a dash when idle (a column of "0 B/s" is noise). */
export const speedText = (v: number | undefined): string => (v && v > 0 ? formatSpeed(v) : '—')

export function StateIcon(props: { hash: string }) {
  const view = () => stateView(tor(props.hash)?.state)
  return (
    <span class={`tp-si tp-t-${view().tone}`} aria-hidden="true">
      <Icon name={view().icon} size={14} />
    </span>
  )
}

export function NameCell(props: { hash: string }) {
  return (
    <>
      <StateIcon hash={props.hash} />
      <span class="tp-name">{tor(props.hash)?.name ?? ''}</span>
    </>
  )
}

export function StateCell(props: { hash: string }) {
  return <span class={`tp-st tp-t-${stateView(tor(props.hash)?.state).tone}`}>{stateLabel(tor(props.hash))}</span>
}

export function ProgressCell(props: { hash: string }) {
  const progress = () => tor(props.hash)?.progress ?? 0
  return (
    <div class="tp-pb">
      <ProgressBar value={progress() * 100} tone={barTone(tor(props.hash)?.state, progress())} />
      <span class="p">{formatPercent(progress())}</span>
    </div>
  )
}

export function TagChips(props: { hash: string }) {
  return (
    <span class="tp-chips">
      <For each={tagList(tor(props.hash)?.tags)}>{(tag) => <span class="tp-chip">{tag}</span>}</For>
    </span>
  )
}

/**
 * A phone's two-line row: the name, then a progress bar with "45.3% · 下载中 · ↓ 1.2 MiB/s · 5分" (the state word in
 * its colour).
 */
export function PhoneCell(props: { hash: string }) {
  const x = () => tor(props.hash)
  const rest = () => {
    const v = x()
    if (!v) return ''
    const parts: string[] = []
    if (v.dlspeed > 0) parts.push(`↓ ${formatSpeed(v.dlspeed)}`)
    if (v.upspeed > 0) parts.push(`↑ ${formatSpeed(v.upspeed)}`)
    if (v.progress < 1 && v.dlspeed > 0) parts.push(etaText(v))
    return parts.length ? ' · ' + parts.join(' · ') : ''
  }
  return (
    <div class="tp-pr">
      <div class="tp-pr1">
        <StateIcon hash={props.hash} />
        <span class="tp-name">{x()?.name ?? ''}</span>
      </div>
      <div class="tp-pr2">
        <ProgressBar value={(x()?.progress ?? 0) * 100} tone={barTone(x()?.state, x()?.progress ?? 0)} />
        <span class="tp-pr-meta">
          {formatPercent(x()?.progress ?? 0)}
          {' · '}
          <span class={`tp-t-${stateView(x()?.state).tone}`}>{stateLabel(x())}</span>
          {rest()}
        </span>
      </div>
    </div>
  )
}
