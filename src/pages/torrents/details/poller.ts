import { batch, createEffect, createSignal, on, onCleanup, type Accessor } from 'solid-js'
import { errorText } from '~/lib/errors'
import { startPolling } from '~/state/poll'
import { isAbort, refreshEvery } from './util'

export interface Polled<T> {
  /** The last answer for the current hash (undefined until the first one). */
  data: Accessor<T | undefined>
  /** Why the last request failed (null after a good one). */
  error: Accessor<string | null>
  /** Nothing has come in yet for the current hash. */
  loading: Accessor<boolean>
  /** Asks again now (after an action); resolves when the answer is in. Never overlaps a request under way. */
  refresh: () => Promise<void>
}

export interface PollOptions<T> {
  hash: Accessor<string>
  /** Fetches for `hash`; `prev` is the value so far for that hash (an incremental API merges onto it). */
  load: (hash: string, signal: AbortSignal, prev: T | undefined) => Promise<T>
  /** Polls while this holds (checked on every tick). */
  allowed?: () => boolean
  /** Remembers the last answer under this key, so coming back to a tab of the same torrent shows it at once. */
  cache?: string
  every?: () => number
}

const lastSeen = new Map<string, { hash: string; value: unknown }>()

/** Forgets the remembered answers (tests). */
export const clearPollCache = (): void => lastSeen.clear()

/**
 * Polls one torrent's data while the calling component lives: restarts from scratch when the hash changes, drops answers
 * that arrive for a hash no longer shown (the request is aborted too), and stops on unmount. Hidden browser tabs pause
 * (startPolling).
 */
export function createPolled<T>(o: PollOptions<T>): Polled<T> {
  const [data, setData] = createSignal<T | undefined>(undefined)
  const [error, setError] = createSignal<string | null>(null)
  const [loading, setLoading] = createSignal(true)
  let current: (() => Promise<void>) | null = null

  createEffect(
    on(o.hash, (hash) => {
      const seen = o.cache ? lastSeen.get(o.cache) : undefined
      let value = seen?.hash === hash ? (seen.value as T) : undefined
      batch(() => {
        setData(() => value)
        setError(null)
        setLoading(value === undefined)
      })
      if (!hash) return
      const ctl = new AbortController()
      let alive = true
      let inFlight: Promise<void> | null = null
      let again: Promise<void> | null = null

      const once = async (): Promise<void> => {
        try {
          const v = await o.load(hash, ctl.signal, value)
          if (!alive) return
          value = v
          if (o.cache) lastSeen.set(o.cache, { hash, value: v })
          batch(() => {
            setData(() => v)
            setError(null)
            setLoading(false)
          })
        } catch (e) {
          if (!alive || isAbort(e)) return
          batch(() => {
            setError(errorText(e))
            setLoading(false)
          })
        }
      }
      // One request at a time: one asked for while another is out runs after it (its answer may predate the change).
      const run = (): Promise<void> => {
        if (!alive) return Promise.resolve()
        if (inFlight) {
          again ??= inFlight.then(() => {
            again = null
            return run()
          })
          return again
        }
        inFlight = once().finally(() => {
          inFlight = null
        })
        return inFlight
      }
      current = run
      const stop = startPolling(run, (o.every ?? refreshEvery)(), { allowed: o.allowed })
      onCleanup(() => {
        alive = false
        ctl.abort()
        stop()
        if (current === run) current = null
      })
    }),
  )

  return { data, error, loading, refresh: () => current?.() ?? Promise.resolve() }
}
