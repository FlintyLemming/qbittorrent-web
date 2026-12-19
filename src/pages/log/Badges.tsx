import { t } from '~/i18n'
import { levelOf, type LevelKey } from './filter'

export const levelLabel = (k: LevelKey): string => t(`log.level_${k}`)
export const peerStatusLabel = (blocked: boolean): string => t(blocked ? 'log.blocked' : 'log.banned')

/** A message type: a dot in the level's colour and its name (the colour alone would not say it). */
export function LevelBadge(props: { type: number }) {
  const key = () => levelOf(props.type).key
  return (
    <span class={`lg-lv ${key()}`}>
      <i class="lg-dot" aria-hidden="true" />
      {levelLabel(key())}
    </span>
  )
}

/** Blocked by the IP filter, or banned (by hand, or for misbehaving). */
export function PeerBadge(props: { blocked: boolean }) {
  return (
    <span class="lg-lv" classList={{ blocked: props.blocked, banned: !props.blocked }} title={t(props.blocked ? 'log.blocked_hint' : 'log.banned_hint')}>
      <i class="lg-dot" aria-hidden="true" />
      {peerStatusLabel(props.blocked)}
    </span>
  )
}
