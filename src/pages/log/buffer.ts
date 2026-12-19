/**
 * The rows a log view holds: both of qBittorrent's logs number their entries with a rising id, so the view keeps them
 * sorted by id (oldest first, newest at the bottom, as qBittorrent shows them) and asks only for what came after the
 * last id it has seen.
 */
export interface LogRow {
  id: number
  timestamp: number
}

/** The most rows a view keeps; older ones fall off the top. */
export const MAX_ROWS = 10_000

/** The highest id in `entries`, or -1 for none. */
export function maxId(entries: readonly { id: number }[]): number {
  let m = -1
  for (const e of entries) if (e.id > m) m = e.id
  return m
}

/** An entry of an API answer as it arrived: an object with a numeric id, anything else unchecked. */
export type RawEntry = { id: number } & Record<string, unknown>

/**
 * The entries of an API answer (null when it is not a list). Those without a whole, non-negative id are dropped (they
 * could not be placed or asked past); `normalize` fills in the rest, so a field an older or newer server leaves out
 * cannot break filtering, copying or display. Without it an entry only gets a timestamp of 0 ("—") when it has none.
 */
export function validEntries<T extends LogRow>(data: unknown, normalize?: (e: RawEntry) => T): T[] | null {
  if (!Array.isArray(data)) return null
  const out: T[] = []
  for (const e of data) {
    if (typeof e !== 'object' || e === null) continue
    const raw = e as RawEntry
    if (!Number.isSafeInteger(raw.id) || raw.id < 0) continue
    if (normalize) out.push(normalize(raw))
    else out.push((Number.isFinite(raw.timestamp) ? raw : { ...raw, timestamp: 0 }) as unknown as T)
  }
  return out
}

/** The same entry: every field equal (entries are flat). */
export function sameEntry(a: object, b: object): boolean {
  const x = a as Record<string, unknown>
  const y = b as Record<string, unknown>
  const keys = Object.keys(x)
  return keys.length === Object.keys(y).length && keys.every((k) => x[k] === y[k])
}

/**
 * Whether qBittorrent restarted (and numbers its log from 0 again) since `known` was received, judged by an answer to a
 * request that asks for `known` again (last_known_id = known.id - 1): the same server always sends it back, unchanged.
 * A restarted one sends nothing (its log is shorter) or a different entry under that id. The entry may be missing only
 * when more came in than the server keeps, and then the answer goes on past it.
 */
export function restartedSince(answer: readonly LogRow[], known: LogRow): boolean {
  const echo = answer.find((e) => e.id === known.id)
  return echo ? !sameEntry(echo, known) : maxId(answer) < known.id
}

const byId = (a: LogRow, b: LogRow) => a.id - b.id

/** Merges two id-ascending lists without duplicates, keeping the newest `max`. */
export function mergeRows<T extends LogRow>(a: readonly T[], b: readonly T[], max = MAX_ROWS): readonly T[] {
  if (!b.length) return a.length > max ? a.slice(a.length - max) : a
  if (!a.length) return b.length > max ? b.slice(b.length - max) : b
  let out: T[]
  if (a[a.length - 1]!.id < b[0]!.id) out = a.concat(b)
  else if (b[b.length - 1]!.id < a[0]!.id) out = b.concat(a)
  else {
    out = []
    let i = 0
    let j = 0
    while (i < a.length || j < b.length) {
      const x = a[i]
      const y = b[j]
      if (y === undefined || (x !== undefined && x.id <= y.id)) {
        out.push(x!)
        i++
        if (y !== undefined && y.id === x!.id) j++
      } else {
        out.push(y)
        j++
      }
    }
  }
  return out.length > max ? out.slice(out.length - max) : out
}

/**
 * Adds the entries of a poll to `rows`. Entries at or below `after` (already seen, or cleared from the view) are left
 * out; the answer's order does not matter. Returns `rows` itself when nothing is new, so the view does not redraw.
 */
export function appendRows<T extends LogRow>(rows: readonly T[], incoming: readonly T[], after: number, max = MAX_ROWS): readonly T[] {
  const floor = Math.max(after, rows.length ? rows[rows.length - 1]!.id : -1)
  const fresh = incoming.filter((e) => e.id > floor).sort(byId)
  if (!fresh.length) return rows
  const unique = fresh.filter((e, i) => i === 0 || e.id !== fresh[i - 1]!.id)
  return mergeRows(rows, unique, max)
}

/** The index of the first row whose id is at least `id` (rows.length when none is). */
export function lowerBound(rows: readonly LogRow[], id: number): number {
  let lo = 0
  let hi = rows.length
  while (lo < hi) {
    const mid = (lo + hi) >>> 1
    if (rows[mid]!.id < id) lo = mid + 1
    else hi = mid
  }
  return lo
}

/** The index of the row with this id, or -1. */
export function indexOfId(rows: readonly LogRow[], id: number): number {
  const i = lowerBound(rows, id)
  return rows[i]?.id === id ? i : -1
}

/**
 * Log times in seconds since the epoch, as qBittorrent's logger keeps them (its own WebUI multiplies by 1000). The API
 * documentation says milliseconds, and some servers and proxies of it send those: a value that large cannot be seconds
 * (it would be thousands of years away), so it is scaled down.
 */
export function logSeconds(timestamp: number): number {
  return timestamp > 1e11 ? Math.floor(timestamp / 1000) : timestamp
}
