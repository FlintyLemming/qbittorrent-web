import type { DirectoryMode, Preferences } from '~/api/types'
import { compareVersions } from '~/api/version'

/**
 * The declarative model of the settings forms. A field is one control; it reads and writes one API key, or a few that
 * qBittorrent only accepts together (a time as hour + minute, a limit with its "enabled" flag). The form keeps every
 * field's state as an `Edit` (what the control shows), converts it to API values only when comparing and saving, and
 * so never loses half-typed text.
 */

export type Kind =
  | 'switch'
  | 'number'
  /** a switch + a number: off sends `offValue` (-1), or `enableKey: false` when the API has a separate flag */
  | 'limit'
  | 'text'
  | 'password'
  | 'textarea'
  | 'path'
  /** a switch + a path: off sends '' (export_dir) */
  | 'optpath'
  | 'select'
  /** hour and minute selects writing `keys` */
  | 'time'
  /** shown, never sent (lists the server computes) */
  | 'readonly'

export type Unit = 'kibs' | 'kib' | 'mib' | 'ms' | 's' | 'min' | 'pct' | 'times'

/** An option of a select; `label` is a key below "settings." (e.g. 'o.encryption.0') or a shared one ('common.none'). */
export interface Opt {
  value: string
  label: string
}

/**
 * When a field is usable: a bare id means "that switch (or limit, or optional path) is on"; `in` / `not` test a select's
 * value; `any` holds when one of its conditions does. A condition on a field the server does not have holds.
 */
export type Cond = string | { key: string; in?: readonly string[]; not?: readonly string[] } | { any: readonly Cond[] }

export interface FieldDef {
  /** The API key, or a name of its own for a field that writes several keys ('time'). */
  id: string
  kind: Kind
  /** Label key below "settings."; default 'f.<id>'. */
  label?: string
  /** A help line: true for 'h.<id>', or a key below "settings." shared by several fields ('h.zero_off'). */
  help?: true | string
  unit?: Unit
  /** API value = shown value × factor (bytes/s shown in KiB/s: 1024). */
  factor?: number
  /** Bounds of the shown value. */
  min?: number
  max?: number
  /** Decimals allowed (ratios). */
  float?: boolean
  /** 'limit' without `enableKey`: the API value meaning "no limit" (default -1). */
  offValue?: number
  /** 'limit': what the box shows while the limit is off (qBittorrent's default for when it is turned on). */
  offText?: string
  /** 'limit': the boolean key qBittorrent reads the value with (max_ratio_enabled + max_ratio). */
  enableKey?: string
  /** 'time': the hour and minute keys. */
  keys?: readonly [string, string]
  /** 'select': fixed options, or options chosen by the loaded value's type (proxy_type was a number before 4.6). */
  options?: readonly Opt[] | ((raw: unknown) => readonly Opt[])
  /** 'select': options loaded from the server by the page. */
  source?: 'interfaces' | 'addresses'
  dependsOn?: Cond | readonly Cond[]
  /** Hidden when the server has this key (the older name of a renamed setting). */
  unless?: string
  /** Shown when the server has this key although it does not return `id` (passwords it never sends back). */
  presentIf?: string
  /** 'password': never shown, sent only when typed (the WebUI password). */
  writeOnly?: boolean
  required?: boolean
  minLength?: number
  rows?: number
  pathMode?: DirectoryMode
  mono?: boolean
  /** Placeholder key below "settings.". */
  placeholder?: string
  /** Needs a restart of qBittorrent to take effect. */
  restart?: boolean
  /** A button beside the control. */
  action?: 'random-port'
  /** Id of a select shown on this field's row (file_log_age + file_log_age_type); that field is not listed itself. */
  companion?: string
  /**
   * The libtorrent the server is built with must be at least this version (`lt`) or older than `ltBelow`: qBittorrent
   * sends every key whatever its build, and its own options page hides the ones that do nothing.
   */
  lt?: string
  ltBelow?: string
  /** Only on these platforms (app/buildInfo's `platform`: 'linux', 'macos', 'windows'), or never on `notOn`. */
  onlyOn?: readonly string[]
  notOn?: readonly string[]
}

/** A rule over several fields, reported on `target`; checked when one of `ids` changed. */
export interface Check {
  ids: readonly string[]
  target: string
  test: (get: (id: string) => Edit | undefined) => FieldError | null
}

export interface Section {
  /** Title key 's.<id>'. */
  id: string
  /** A note under the title, 'sh.<id>'. */
  note?: boolean
  /** A warning box under the title, key below "settings.". */
  warn?: string
  fields: readonly FieldDef[]
  checks?: readonly Check[]
  /** Content the page draws itself: the watched folders (read-only), the WebUI's API key (its own requests). */
  extra?: 'scan-dirs' | 'api-key'
  /** Buttons at the end of the card. */
  actions?: readonly ('test-email' | 'rss-rules')[]
}

export interface Edit {
  on: boolean
  text: string
}

export type Draft = Record<string, Edit>

/** A message key below "settings." with its parameters. */
export interface FieldError {
  key: string
  params?: Record<string, string | number>
}

const has = (prefs: Preferences, key: string): boolean => Object.prototype.hasOwnProperty.call(prefs, key)

/** The API keys a field reads and writes. */
export function apiKeys(def: FieldDef): string[] {
  if (def.kind === 'readonly') return []
  if (def.kind === 'time' && def.keys) return [...def.keys]
  if (def.kind === 'limit' && def.enableKey) return [def.enableKey, def.id]
  return [def.id]
}

/** The server has this setting (fields of other qBittorrent versions stay hidden). */
export function isPresent(def: FieldDef, prefs: Preferences): boolean {
  if (def.unless && has(prefs, def.unless)) return false
  if (def.writeOnly) return !!def.presentIf && has(prefs, def.presentIf)
  const keys = def.kind === 'readonly' ? [def.id] : apiKeys(def)
  if (keys.every((k) => has(prefs, k))) return true
  return !!def.presentIf && has(prefs, def.presentIf)
}

/** What app/buildInfo says about the server: the fields its build has no use for stay hidden. */
export interface Build {
  libtorrent?: string
  platform?: string
}

/** "2.0.11.0" → "2.0.11.0"; anything that does not start with a number → null. */
const versionOf = (s: string | undefined): string | null => /^\d+(\.\d+)*/.exec(s?.trim() ?? '')?.[0] ?? null

/** The server's build has a use for this field; an unknown build (older servers, a failed request) shows everything. */
export function buildAllows(def: FieldDef, build: Build | null | undefined): boolean {
  if (!build) return true
  const lt = versionOf(build.libtorrent)
  if (lt && def.lt && compareVersions(lt, def.lt) < 0) return false
  if (lt && def.ltBelow && compareVersions(lt, def.ltBelow) >= 0) return false
  const os = build.platform
  if (os) {
    if (def.onlyOn && !def.onlyOn.includes(os)) return false
    if (def.notOn && def.notOn.includes(os)) return false
  }
  return true
}

/** The server has what a section draws itself (the watched folders, the API key). */
export function extraPresent(section: Section, prefs: Preferences): boolean {
  if (section.extra === 'scan-dirs') return has(prefs, 'scan_dirs')
  if (section.extra === 'api-key') return has(prefs, 'web_ui_api_key')
  return false
}

/** A password the server does not send back: the box starts empty and is sent only when typed. */
export const isWriteOnly = (def: FieldDef, prefs: Preferences): boolean =>
  def.kind === 'password' && (!!def.writeOnly || !has(prefs, def.id))

/** 1.5 → "1.5", 0.9765625 → "0.98", 1024 → "1024". */
export function formatNumber(n: number): string {
  if (!Number.isFinite(n)) return ''
  if (Number.isInteger(n)) return String(n)
  return String(Math.round(n * 100) / 100)
}

const pad2 = (n: number): string => String(n).padStart(2, '0')
const asNumber = (raw: unknown): number => (typeof raw === 'number' ? raw : typeof raw === 'string' && raw.trim() !== '' ? Number(raw) : NaN)
const asText = (raw: unknown): string => (raw === undefined || raw === null ? '' : String(raw))

/** The control state of a field for the server's values. */
export function toEdit(def: FieldDef, prefs: Preferences): Edit {
  const raw = prefs[def.id]
  const factor = def.factor ?? 1
  switch (def.kind) {
    case 'switch':
      return { on: raw === true, text: '' }
    case 'number': {
      const n = asNumber(raw)
      return { on: false, text: Number.isNaN(n) ? '' : formatNumber(n / factor) }
    }
    case 'limit': {
      const n = asNumber(raw)
      const on = def.enableKey ? prefs[def.enableKey] === true : n > 0
      const shown = !Number.isNaN(n) && (def.enableKey ? n >= 0 : n > 0)
      return { on, text: shown ? formatNumber(n / factor) : def.offText ?? '' }
    }
    case 'optpath': {
      const text = asText(raw)
      return { on: text !== '', text }
    }
    case 'time': {
      const [hk, mk] = def.keys ?? ['', '']
      const h = asNumber(prefs[hk])
      const m = asNumber(prefs[mk])
      return { on: false, text: Number.isNaN(h) || Number.isNaN(m) ? '' : `${pad2(h)}:${pad2(m)}` }
    }
    case 'password':
      return { on: false, text: isWriteOnly(def, prefs) ? '' : asText(raw) }
    case 'readonly':
      return { on: false, text: Array.isArray(raw) ? raw.join('\n') : asText(raw) }
    default:
      return { on: false, text: asText(raw) }
  }
}

/** The starting state of every field the server has. */
export function initialDraft(defs: readonly FieldDef[], prefs: Preferences): Draft {
  const out: Draft = {}
  for (const d of defs) if (isPresent(d, prefs)) out[d.id] = toEdit(d, prefs)
  return out
}

const INT = /^-?\d+$/
const FLOAT = /^-?(\d+\.?\d*|\.\d+)$/

/** The shown number, or null when the text is not one (bounds are checked by `fieldError`). */
export function parseNumber(def: FieldDef, text: string): number | null {
  const s = text.trim()
  if (!(def.float || (def.factor ?? 1) !== 1 ? FLOAT : INT).test(s)) return null
  const n = Number(s)
  return Number.isFinite(n) ? n : null
}

const TIME = /^(\d{1,2}):(\d{2})$/

export function parseTime(text: string): [number, number] | null {
  const m = TIME.exec(text.trim())
  if (!m) return null
  const h = Number(m[1])
  const min = Number(m[2])
  return h < 24 && min < 60 ? [h, min] : null
}

/** The API value a number field sends: shown × factor, whole unless the field takes decimals. */
function apiNumber(def: FieldDef, n: number): number {
  const v = n * (def.factor ?? 1)
  return def.float ? v : Math.round(v)
}

/**
 * The API values a field's state stands for, or null when its text cannot be read (half-typed numbers). `raw` is the
 * value the server sent: a select answers in its type (number, boolean or string).
 */
export function toApi(def: FieldDef, edit: Edit, raw: unknown, writeOnly = false): Preferences | null {
  switch (def.kind) {
    case 'readonly':
      return {}
    case 'switch':
      return { [def.id]: edit.on }
    case 'number': {
      const n = parseNumber(def, edit.text)
      return n === null ? null : { [def.id]: apiNumber(def, n) }
    }
    case 'limit': {
      if (def.enableKey) {
        if (!edit.on) return { [def.enableKey]: false }
        const n = parseNumber(def, edit.text)
        return n === null ? null : { [def.enableKey]: true, [def.id]: apiNumber(def, n) }
      }
      if (!edit.on) return { [def.id]: def.offValue ?? -1 }
      const n = parseNumber(def, edit.text)
      return n === null ? null : { [def.id]: apiNumber(def, n) }
    }
    case 'optpath':
      return { [def.id]: edit.on ? edit.text.trim() : '' }
    case 'path':
      return { [def.id]: edit.text.trim() }
    case 'time': {
      const t = parseTime(edit.text)
      const [hk, mk] = def.keys ?? ['', '']
      return t ? { [hk]: t[0], [mk]: t[1] } : null
    }
    case 'select':
      if (typeof raw === 'number') {
        const n = Number(edit.text)
        return edit.text.trim() !== '' && Number.isFinite(n) ? { [def.id]: n } : null
      }
      if (typeof raw === 'boolean') return { [def.id]: edit.text === 'true' }
      return { [def.id]: edit.text }
    case 'password':
      return writeOnly && edit.text === '' ? {} : { [def.id]: edit.text }
    default:
      return { [def.id]: edit.text }
  }
}

function sameValues(a: Preferences, b: Preferences): boolean {
  const ka = Object.keys(a)
  if (ka.length !== Object.keys(b).length) return false
  return ka.every((k) => has(b, k) && JSON.stringify(a[k]) === JSON.stringify(b[k]))
}

/** The field's state means other values than the ones loaded (unreadable text counts as changed when it differs). */
export function isChanged(def: FieldDef, initial: Edit | undefined, edit: Edit | undefined, raw: unknown, writeOnly = false): boolean {
  if (!initial || !edit) return false
  if (initial.on === edit.on && initial.text === edit.text) return false
  const a = toApi(def, initial, raw, writeOnly)
  const b = toApi(def, edit, raw, writeOnly)
  if (!a || !b) return true
  return !sameValues(a, b)
}

/** The format and bounds error of one field, or null. Fields that are off (limits, optional paths) have none. */
export function fieldError(def: FieldDef, edit: Edit, writeOnly = false): FieldError | null {
  switch (def.kind) {
    case 'number':
    case 'limit': {
      if (def.kind === 'limit' && !edit.on) return null
      if (edit.text.trim() === '') return { key: 'err.required' }
      const n = parseNumber(def, edit.text)
      if (n === null) return { key: def.float || (def.factor ?? 1) !== 1 ? 'err.number' : 'err.int' }
      const { min, max } = def
      if (min !== undefined && max !== undefined && (n < min || n > max)) return { key: 'err.range', params: { min, max } }
      if (min !== undefined && n < min) return { key: 'err.min', params: { min } }
      if (max !== undefined && n > max) return { key: 'err.max', params: { max } }
      return null
    }
    case 'time':
      return parseTime(edit.text) ? null : { key: 'err.time' }
    case 'optpath':
      return edit.on && edit.text.trim() === '' ? { key: 'err.required' } : null
    case 'text':
    case 'path':
    case 'textarea':
    case 'password': {
      const s = def.kind === 'path' ? edit.text.trim() : edit.text
      // Blanks fill no required host or URL; a password may be anything.
      const blank = def.kind === 'password' ? s === '' : s.trim() === ''
      if (blank && def.required) return writeOnly && def.kind === 'password' ? null : { key: 'err.required' }
      if (s === '') return null
      if (def.minLength && s.length < def.minLength) return { key: 'err.minlen', params: { n: def.minLength } }
      return null
    }
    default:
      return null
  }
}

/** A field's state as a condition sees it. */
function condHolds(cond: Cond, get: (id: string) => Edit | undefined, defOf: (id: string) => FieldDef | undefined): boolean {
  if (typeof cond !== 'string' && 'any' in cond) return cond.any.some((c) => condHolds(c, get, defOf))
  const id = typeof cond === 'string' ? cond : cond.key
  const edit = get(id)
  const def = defOf(id)
  if (!edit || !def) return true // the server lacks the setting this one hangs on: nothing to wait for
  if (typeof cond === 'string') return def.kind === 'select' ? edit.text === 'true' : edit.on
  if (cond.in && !cond.in.includes(edit.text)) return false
  if (cond.not && cond.not.includes(edit.text)) return false
  return true
}

/** Every condition of the field holds (it is usable). */
export function isEnabled(def: FieldDef, get: (id: string) => Edit | undefined, defOf: (id: string) => FieldDef | undefined): boolean {
  if (!def.dependsOn) return true
  const conds: readonly Cond[] = Array.isArray(def.dependsOn) ? def.dependsOn : [def.dependsOn as Cond]
  return conds.every((c) => condHolds(c, get, defOf))
}

export interface Assessment {
  /** Ids of the fields whose state differs from the loaded values. */
  changed: Set<string>
  /** Errors to show and to block saving with: changed fields, required ones left empty, rules over changed fields. */
  errors: Map<string, FieldError>
  /** The values to send: only the changed fields' keys. */
  payload: Preferences
}

/**
 * Compares the form with the loaded values. A field that is changed but disabled and unreadable is left out (its
 * parent switch is off, so the user cannot see it to fix it, and qBittorrent ignores it anyway).
 */
export function assess(
  defs: readonly FieldDef[],
  checks: readonly Check[],
  prefs: Preferences,
  initial: Draft,
  draft: Draft,
): Assessment {
  const byId = new Map(defs.map((d) => [d.id, d]))
  const get = (id: string) => draft[id]
  const defOf = (id: string) => (draft[id] ? byId.get(id) : undefined)
  const changed = new Set<string>()
  const errors = new Map<string, FieldError>()
  const payload: Preferences = {}
  for (const def of defs) {
    const edit = draft[def.id]
    if (!edit) continue
    const wo = isWriteOnly(def, prefs)
    const isOn = isEnabled(def, get, defOf)
    const dirty = isChanged(def, initial[def.id], edit, prefs[def.id], wo)
    if (dirty) changed.add(def.id)
    const err = isOn ? fieldError(def, edit, wo) : null
    // Unchanged values are the server's own: only a required one left empty (turned on just now) is the user's to fix.
    // An optional path switched on with no path yet still sends '' (no change), but must not look saved as on.
    if (err && (dirty || ((def.required || def.kind === 'optpath') && err.key === 'err.required'))) errors.set(def.id, err)
    if (!dirty) continue
    const values = toApi(def, edit, prefs[def.id], wo)
    if (values) Object.assign(payload, values)
  }
  for (const c of checks) {
    if (errors.has(c.target) || !draft[c.target] || !c.ids.some((id) => changed.has(id))) continue
    const tdef = byId.get(c.target)
    if (tdef && !isEnabled(tdef, get, defOf)) continue
    const err = c.test(get)
    if (err) errors.set(c.target, err)
  }
  return { changed, errors, payload }
}

/** A random port for incoming connections, as qBittorrent's "Random" button picks it. */
export const randomPort = (rand: () => number = Math.random): number => 1024 + Math.floor(rand() * (65535 - 1024 + 1))

export interface ScanDir {
  path: string
  /** 'monitored': into the watched folder itself; 'default': the default save path; else a folder of its own. */
  target: 'monitored' | 'default' | string
}

/** The watched folders of `scan_dirs` ({folder: 0 | 1 | "save path"}), sorted by folder. */
export function scanDirRows(value: unknown): ScanDir[] {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return []
  return Object.entries(value as Record<string, unknown>)
    .map(([path, v]): ScanDir => ({ path, target: v === 0 ? 'monitored' : v === 1 ? 'default' : String(v) }))
    .sort((a, b) => a.path.localeCompare(b.path))
}

/** The fields a condition hangs on (a dependent field is indented under its parent when both share a card). */
export function condKeys(dependsOn: FieldDef['dependsOn']): string[] {
  if (!dependsOn) return []
  const conds: readonly Cond[] = Array.isArray(dependsOn) ? dependsOn : [dependsOn as Cond]
  return conds.flatMap((c) => (typeof c === 'string' ? [c] : 'any' in c ? condKeys(c.any) : [c.key]))
}
