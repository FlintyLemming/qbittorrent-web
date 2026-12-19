/**
 * Which store: localStorage by default, 'session' for sessionStorage, or a Storage object (tests). The globals are only
 * touched inside the helpers' try: a browser that blocks site data throws on merely reading them.
 */
export type Store = Storage | 'session'

const resolve = (store?: Store): Storage => (store === 'session' ? sessionStorage : store ?? localStorage)

/** 'null', 'array', 'object', 'string', 'number' or 'boolean': the JSON kind of a value. */
const kind = (v: unknown): string => (v === null ? 'null' : Array.isArray(v) ? 'array' : typeof v)

/**
 * The stored value, or `fallback` when there is none, it is not JSON or it is of another kind than `fallback` (a corrupt or
 * hand-edited entry such as 'null' where an object belongs). A null fallback takes any kind: the caller checks.
 */
export function readJSON<T>(key: string, fallback: T, store?: Store): T {
  try {
    const raw = resolve(store).getItem(key)
    if (raw === null) return fallback
    const v: unknown = JSON.parse(raw)
    return fallback === null || kind(v) === kind(fallback) ? (v as T) : fallback
  } catch {
    return fallback
  }
}

/** False when the value could not be kept (quota exceeded or storage unavailable). */
export function writeJSON(key: string, value: unknown, store?: Store): boolean {
  try {
    resolve(store).setItem(key, JSON.stringify(value))
    return true
  } catch {
    return false
  }
}

export function removeKey(key: string, store?: Store): void {
  try {
    resolve(store).removeItem(key)
  } catch {
    // storage unavailable: nothing was kept there
  }
}
