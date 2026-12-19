/**
 * Speed and share limits as the dialogs edit them. The API speaks bytes/s (0 or less = unlimited); fields show whole KiB/s,
 * as qBittorrent's own WebUI does. Share limits use -2 for "the global limit" and -1 for "no limit".
 */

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
}

export interface ShareLimits {
  ratioLimit: number
  seedingTimeLimit: number
  inactiveSeedingTimeLimit: number
}

export const defaultShareForm = (): ShareForm => ({
  mode: 'global',
  ratioOn: false,
  ratio: '1',
  seedOn: false,
  seed: '1440',
  inactiveOn: false,
  inactive: '1440',
})

/** A torrent's limits (ratio_limit, seeding_time_limit, inactive_seeding_time_limit) → the dialog's form, as qBittorrent's dialog reads them. */
export function shareFormOf(ratio: number, seed: number, inactive: number = USE_GLOBAL): ShareForm {
  const f = defaultShareForm()
  if (ratio === USE_GLOBAL && seed === USE_GLOBAL && inactive === USE_GLOBAL) return f
  if (ratio === NO_LIMIT && seed === NO_LIMIT && inactive === NO_LIMIT) return { ...f, mode: 'unlimited' }
  const num = (v: number, digits: number) => String(Number(v.toFixed(digits)))
  return {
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

/** The form → API values; in custom mode an unticked limit is "no limit". Names the field that is not a valid number. */
export function shareLimitsOf(f: ShareForm): ShareLimits | { error: ShareError } {
  if (f.mode === 'global') return { ratioLimit: USE_GLOBAL, seedingTimeLimit: USE_GLOBAL, inactiveSeedingTimeLimit: USE_GLOBAL }
  if (f.mode === 'unlimited') return { ratioLimit: NO_LIMIT, seedingTimeLimit: NO_LIMIT, inactiveSeedingTimeLimit: NO_LIMIT }
  const ratio = f.ratioOn ? parseBounded(f.ratio, MAX_RATIO_LIMIT, false) : NO_LIMIT
  if (ratio === null) return { error: 'ratio' }
  const seed = f.seedOn ? parseBounded(f.seed, MAX_MINUTES, true) : NO_LIMIT
  if (seed === null) return { error: 'seed' }
  const inactive = f.inactiveOn ? parseBounded(f.inactive, MAX_MINUTES, true) : NO_LIMIT
  if (inactive === null) return { error: 'inactive' }
  return { ratioLimit: ratio, seedingTimeLimit: seed, inactiveSeedingTimeLimit: inactive }
}

function parseBounded(text: string, max: number, integer: boolean): number | null {
  const s = text.trim()
  if (!(integer ? /^\d+$/ : /^\d+(\.\d+)?$/).test(s)) return null
  const n = Number(s)
  return n <= max ? n : null
}
