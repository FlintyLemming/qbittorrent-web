/**
 * Which columns the torrent table shows, in what order and how wide. The layout is persisted, so it is normalised
 * against the columns this version knows: unknown ids drop out, `name` is always there.
 */

/** Every column, in default order. */
export const COLUMN_IDS = [
  'name',
  'size',
  'total_size',
  'progress',
  'state',
  'num_seeds',
  'num_leechs',
  'dlspeed',
  'upspeed',
  'eta',
  'ratio',
  'category',
  'tags',
  'added_on',
  'completion_on',
  'tracker',
  'dl_limit',
  'up_limit',
  'downloaded',
  'uploaded',
  'downloaded_session',
  'uploaded_session',
  'amount_left',
  'time_active',
  'save_path',
  'completed',
  'ratio_limit',
  'share_limits_mode',
  'share_limit_action',
  'seen_complete',
  'last_activity',
  'availability',
  'priority',
  'popularity',
  'reannounce',
  'infohash_v1',
  'infohash_v2',
] as const

export type ColumnId = (typeof COLUMN_IDS)[number]

export const DEFAULT_VISIBLE: readonly ColumnId[] = [
  'name',
  'size',
  'progress',
  'state',
  'num_seeds',
  'num_leechs',
  'dlspeed',
  'upspeed',
  'eta',
  'ratio',
  'category',
  'tags',
  'added_on',
]

/** The one column that cannot be hidden. */
export const FIXED_COLUMN: ColumnId = 'name'

export interface ColumnLayout {
  /** Shown columns, in display order. */
  visible: string[]
  /** Widths the user dragged, by id. */
  widths: Record<string, number>
}

export const defaultLayout = (): ColumnLayout => ({ visible: [...DEFAULT_VISIBLE], widths: {} })

const KNOWN = new Set<string>(COLUMN_IDS)
export const isColumnId = (id: string): id is ColumnId => KNOWN.has(id)

const MIN_W = 40
const MAX_W = 1200

/** Any stored value → a usable layout (bad pieces fall back to the defaults). */
export function normalizeLayout(v: unknown): ColumnLayout {
  if (typeof v !== 'object' || v === null) return defaultLayout()
  const raw = v as { visible?: unknown; widths?: unknown }
  const seen = new Set<string>()
  const visible = Array.isArray(raw.visible)
    ? raw.visible.filter((id): id is string => typeof id === 'string' && isColumnId(id) && !seen.has(id) && !!seen.add(id))
    : [...DEFAULT_VISIBLE]
  if (!visible.includes(FIXED_COLUMN)) visible.unshift(FIXED_COLUMN)
  const widths: Record<string, number> = {}
  if (typeof raw.widths === 'object' && raw.widths !== null) {
    for (const [id, w] of Object.entries(raw.widths as Record<string, unknown>)) {
      if (isColumnId(id) && typeof w === 'number' && Number.isFinite(w)) widths[id] = Math.round(Math.min(MAX_W, Math.max(MIN_W, w)))
    }
  }
  return { visible, widths }
}

/**
 * Shows a hidden column where it belongs by default (after the nearest shown column that comes before it), or hides a
 * shown one. `name` stays.
 */
export function toggleColumn(l: ColumnLayout, id: string): ColumnLayout {
  if (!isColumnId(id) || id === FIXED_COLUMN) return l
  if (l.visible.includes(id)) return { ...l, visible: l.visible.filter((c) => c !== id) }
  const order = COLUMN_IDS as readonly string[]
  const at = order.indexOf(id)
  let insertAt = 0
  for (let i = at - 1; i >= 0; i--) {
    const j = l.visible.indexOf(order[i]!)
    if (j >= 0) {
      insertAt = j + 1
      break
    }
  }
  const visible = [...l.visible]
  visible.splice(insertAt, 0, id)
  return { ...l, visible }
}

/** Moves a shown column to position `to` (clamped) among the shown ones. */
export function moveColumn(l: ColumnLayout, id: string, to: number): ColumnLayout {
  const from = l.visible.indexOf(id)
  if (from < 0) return l
  const visible = [...l.visible]
  visible.splice(from, 1)
  const at = Math.max(0, Math.min(visible.length, to))
  visible.splice(at, 0, id)
  return visible.every((c, i) => c === l.visible[i]) ? l : { ...l, visible }
}

export function setColumnWidth(l: ColumnLayout, id: string, width: number): ColumnLayout {
  const w = Math.round(Math.min(MAX_W, Math.max(MIN_W, width)))
  return l.widths[id] === w ? l : { ...l, widths: { ...l.widths, [id]: w } }
}

/**
 * Moves column `id` to position `to` among `shown` (the columns on screen, which may be fewer than `l.visible`: a
 * column the server has no data for is kept in the layout but not shown). Hidden entries keep their slots.
 */
export function reorderShown(l: ColumnLayout, shown: readonly string[], id: string, to: number): ColumnLayout {
  const from = shown.indexOf(id)
  if (from < 0) return l
  const next = [...shown]
  next.splice(from, 1)
  next.splice(Math.max(0, Math.min(next.length, to)), 0, id)
  const onScreen = new Set(shown)
  let k = 0
  const visible = l.visible.map((c) => (onScreen.has(c) ? next[k++]! : c))
  return visible.every((c, i) => c === l.visible[i]) ? l : { ...l, visible }
}
