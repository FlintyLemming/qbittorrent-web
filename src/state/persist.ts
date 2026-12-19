import { createSignal, type Accessor } from 'solid-js'
import { readJSON, removeKey, writeJSON } from '~/lib/storage'

/**
 * A signal kept in localStorage under "qbw.<key>". The stored value must be of the fallback's JSON kind (see readJSON)
 * and pass `valid`, else the fallback is used. Each page declares its own: column layout, sort, panel sizes, filters.
 */
type Persisted<T> = [Accessor<T>, (v: T | ((prev: T) => T)) => void]
// Overloads: without them persisted('k', 15) would infer the literal type 15 and refuse any other number.
// `legacyKey`: a key this value was kept under before (without "qbw."); read once, moved, then removed.
export function persisted(key: string, fallback: number, valid?: (v: number) => boolean, legacyKey?: string): Persisted<number>
export function persisted(key: string, fallback: string, valid?: (v: string) => boolean, legacyKey?: string): Persisted<string>
export function persisted(key: string, fallback: boolean, valid?: (v: boolean) => boolean, legacyKey?: string): Persisted<boolean>
export function persisted<T>(key: string, fallback: T, valid?: (v: T) => boolean, legacyKey?: string): Persisted<T>
export function persisted<T>(key: string, fallback: T, valid?: (v: T) => boolean, legacyKey?: string): Persisted<T> {
  const full = 'qbw.' + key
  if (legacyKey) {
    const old = 'qbw.' + legacyKey
    const moved = readJSON<T | null>(old, null)
    if (moved !== null && readJSON<T | null>(full, null) === null) writeJSON(full, moved)
    removeKey(old)
  }
  const saved = readJSON<T>(full, fallback)
  const [get, set] = createSignal<T>(valid && !valid(saved) ? fallback : saved)
  const put = (v: T | ((prev: T) => T)) => {
    const next = typeof v === 'function' ? (v as (p: T) => T)(get()) : v
    set(() => next)
    writeJSON(full, next)
  }
  return [get, put]
}
