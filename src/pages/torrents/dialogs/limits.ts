/**
 * Speed and share limits as the dialogs edit them. The API speaks bytes/s (0 or less = unlimited); fields show whole KiB/s,
 * as qBittorrent's own WebUI does. Share limits use -2 for "the global limit" and -1 for "no limit".
 */
import type { ShareLimitAction, ShareLimitsMode } from '~/api/types'

export const USE_GLOBAL = -2
export const NO_LIMIT = -1
/** qBittorrent's caps (the desktop dialog's ranges): ratio 9998, a year of minutes. */
export const MAX_RATIO_LIMIT = 9998
export const MAX_MINUTES = 525600

/** Bytes/s → whole KiB/s for a field (a limit under 1 KiB/s still shows as 1); 0 for unlimited. */
export const bytesToKiB = (bytes: number): number => (bytes > 0 ? Math.max(1, Math.round(bytes / 1024)) : 0)

/** KiB/s → bytes/s; 0 stays 0 (unlimited). */
export const kibToBytes = (kib: number): number => (kib > 0 ? Math.round(kib * 1024) : 0)

/** A KiB/s field's text → bytes/s: '' and 0 mean unlimited (0); null when it is not a number ≥ 0. */
export function parseKiBField(text: string): number | null {
  const s = text.trim()
  if (s === '') return 0
  if (!/^\d+(\.\d+)?$/.test(s)) return null
  return kibToBytes(Number(s))
}

/** The field text for a limit in bytes/s: '' when unlimited, else whole KiB/s. */
export const kibText = (bytes: number | undefined): string => (bytes === undefined || bytes <= 0 ? '' : String(bytesToKiB(bytes)))

/** The one value all of `values` share, or undefined when they differ (or there are none). */
export function commonValue<T>(values: readonly T[]): T | undefined {
  if (!values.length) return undefined
  const first = values[0]!
  return values.every((v) => v === first) ? first : undefined
}

// ---- Share limits ----

export type ShareMode = 'global' | 'unlimited' | 'custom'

/** What happens when a limit is reached (API 2.12+), in qBittorrent's order. */
export const SHARE_ACTIONS: readonly ShareLimitAction[] = ['Default', 'Stop', 'Remove', 'RemoveWithContent', 'EnableSuperSeeding']
/** Whether any limit or all of them must be reached (API 2.15.3+). */
export const SHARE_LIMITS_MODES: readonly ShareLimitsMode[] = ['Default', 'MatchAny', 'MatchAll']

/** A torrent's `share_limit_action` as the dialogs take it: 'Default' when absent (older servers) or unknown. */
export const shareActionOf = (v: unknown): ShareLimitAction =>
  SHARE_ACTIONS.includes(v as ShareLimitAction) ? (v as ShareLimitAction) : 'Default'
/** A torrent's `share_limits_mode`, 'Default' when absent or unknown. */
export const limitsModeOf = (v: unknown): ShareLimitsMode =>
  SHARE_LIMITS_MODES.includes(v as ShareLimitsMode) ? (v as ShareLimitsMode) : 'Default'

export interface ShareForm {
  mode: ShareMode
  ratioOn: boolean
  ratio: string
  seedOn: boolean
  /** minutes */
  seed: string
  inactiveOn: boolean
  /** minutes */
  inactive: string
  /** API 2.12+; independent of `mode`, as in qBittorrent's own share-limit editor. */
  action: ShareLimitAction
  /** API 2.15.3+. */
  limitsMode: ShareLimitsMode
}

export interface ShareLimits {
  ratioLimit: number
  seedingTimeLimit: number
  inactiveSeedingTimeLimit: number
  /** As the form holds it, also with "no limit" (the dialogs disable the choice there but keep what it held). */
  action: ShareLimitAction
  limitsMode: ShareLimitsMode
}

export const defaultShareForm = (): ShareForm => ({
  mode: 'global',
  ratioOn: false,
  ratio: '1',
  seedOn: false,
  seed: '1440',
  inactiveOn: false,
  inactive: '1440',
  action: 'Default',
  limitsMode: 'Default',
})

/**
 * A torrent's limits (ratio_limit, seeding_time_limit, inactive_seeding_time_limit, and on newer servers
 * share_limit_action / share_limits_mode) → the dialog's form, as qBittorrent's dialog reads them.
 */
export function shareFormOf(
  ratio: number,
  seed: number,
  inactive: number = USE_GLOBAL,
  extra: { action?: ShareLimitAction; limitsMode?: ShareLimitsMode } = {},
): ShareForm {
  const f = { ...defaultShareForm(), action: extra.action ?? 'Default', limitsMode: extra.limitsMode ?? 'Default' }
  if (ratio === USE_GLOBAL && seed === USE_GLOBAL && inactive === USE_GLOBAL) return f
  if (ratio === NO_LIMIT && seed === NO_LIMIT && inactive === NO_LIMIT) return { ...f, mode: 'unlimited' }
  const num = (v: number, digits: number) => String(Number(v.toFixed(digits)))
  return {
    ...f,
    mode: 'custom',
    ratioOn: ratio >= 0,
    ratio: ratio >= 0 ? num(ratio, 2) : f.ratio,
    seedOn: seed >= 0,
    seed: seed >= 0 ? num(seed, 0) : f.seed,
    inactiveOn: inactive >= 0,
    inactive: inactive >= 0 ? num(inactive, 0) : f.inactive,
  }
}

export type ShareError = 'ratio' | 'seed' | 'inactive'

/**
 * The form → API values; in custom mode an unticked limit is "no limit". Names the field that is not a valid number. The
 * action and mode go along as the form holds them (also with "no limit", where nothing can reach them), so that setting
 * only the limits never resets what the torrent does when one is reached.
 */
export function shareLimitsOf(f: ShareForm): ShareLimits | { error: ShareError } {
  const after = { action: f.action, limitsMode: f.limitsMode }
  if (f.mode === 'global') return { ratioLimit: USE_GLOBAL, seedingTimeLimit: USE_GLOBAL, inactiveSeedingTimeLimit: USE_GLOBAL, ...after }
  if (f.mode === 'unlimited') return { ratioLimit: NO_LIMIT, seedingTimeLimit: NO_LIMIT, inactiveSeedingTimeLimit: NO_LIMIT, ...after }
  const ratio = f.ratioOn ? parseBounded(f.ratio, MAX_RATIO_LIMIT, false) : NO_LIMIT
  if (ratio === null) return { error: 'ratio' }
  const seed = f.seedOn ? parseBounded(f.seed, MAX_MINUTES, true) : NO_LIMIT
  if (seed === null) return { error: 'seed' }
  const inactive = f.inactiveOn ? parseBounded(f.inactive, MAX_MINUTES, true) : NO_LIMIT
  if (inactive === null) return { error: 'inactive' }
  return { ratioLimit: ratio, seedingTimeLimit: seed, inactiveSeedingTimeLimit: inactive, ...after }
}

function parseBounded(text: string, max: number, integer: boolean): number | null {
  const s = text.trim()
  if (!(integer ? /^\d+$/ : /^\d+(\.\d+)?$/).test(s)) return null
  const n = Number(s)
  return n <= max ? n : null
}
