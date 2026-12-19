import { createSignal, type Accessor } from 'solid-js'
import { ApiError } from '~/api/http'
import { startPolling } from '~/state/poll'
import { appendRows, MAX_ROWS, maxId, mergeRows, restartedSince, validEntries, type LogRow, type RawEntry } from './buffer'
import { asApiError } from './errors'

export type FeedKind = 'main' | 'peers'

/** How often a visible log asks for new entries. */
export const POLL_MS = 2000

/**
 * The entry up to which the user cleared each view (its id is the mark). Kept for as long as the app runs, so leaving
 * the log page and coming back does not bring the cleared entries back (qBittorrent itself keeps them). The whole entry
 * is kept so a restarted qBittorrent, which numbers from 0 again, can be told apart from the one that was cleared.
 */
const clearedAt: Record<FeedKind, LogRow | null> = { main: null, peers: null }
const markOf = (kind: FeedKind): number => clearedAt[kind]?.id ?? -1

/** Forgets the cleared marks (tests). */
export function resetClearMarks(): void {
  clearedAt.main = null
  clearedAt.peers = null
}

export interface LogFeed<T extends LogRow> {
  /** Entries held, oldest first (at most `max`). */
  rows: Accessor<readonly T[]>
  /** The first answer has arrived. */
  loaded: Accessor<boolean>
  /** The last request's failure, null after a good one. */
  error: Accessor<ApiError | null>
  /** The view was cleared: an empty list then means "nothing new since". */
  cleared: Accessor<boolean>
  /** Polls every POLL_MS (paused while the browser tab is hidden); returns the stop function. */
  start(): () => void
  /** Asks for new entries now (after any request already under way). */
  refresh(): Promise<void>
  /** Empties the view and keeps polling from the last id; returns the undo. */
  clear(): () => void
}

export interface FeedOptions<T> {
  max?: number
  every?: number
  /** Makes each entry of an answer whole (see validEntries). */
  normalize?: (e: RawEntry) => T
}

/**
 * One of qBittorrent's logs, fetched incrementally: the first request asks for everything the server keeps
 * (last_known_id = -1), each later one for the last entry seen and what came after it. That entry coming back
 * unchanged says the server is the same one; when it does not, qBittorrent restarted (its ids start from 0 again, so
 * asking past the old last id would show nothing until the new log caught up, and then skip its start), and the view
 * starts over with the new log. Requests never overlap, no id is added twice, and at most `max` rows are kept.
 */
export function createLogFeed<T extends LogRow>(kind: FeedKind, fetch: (lastKnownId: number) => Promise<unknown>, o: FeedOptions<T> = {}): LogFeed<T> {
  const max = o.max ?? MAX_ROWS
  const [rows, setRows] = createSignal<readonly T[]>([])
  const [loaded, setLoaded] = createSignal(false)
  const [error, setError] = createSignal<ApiError | null>(null)
  const [cleared, setCleared] = createSignal(clearedAt[kind] !== null)
  /** The newest entry received: its id is the last known id. */
  let last: T | null = null
  /** Bumped when the server restarted: an undo of a clear from before then has nothing to put back. */
  let epoch = 0
  /** The rows are those of a qBittorrent that has restarted since: the next answer replaces them. */
  let stale = false
  let chain: Promise<void> = Promise.resolve()

  async function once(): Promise<void> {
    try {
      const known = last
      let got = validEntries<T>(await fetch(known ? known.id - 1 : -1), o.normalize)
      if (!got) throw new ApiError(200, 'bad_json')
      if (known && restartedSince(got, known)) {
        // Start over from the new server's whole log.
        last = null
        stale = true
        epoch++
        forgetClear()
        got = validEntries<T>(await fetch(-1), o.normalize)
        if (!got) throw new ApiError(200, 'bad_json')
      }
      // The first answer of a page opened again after a clear: the mark may belong to an earlier run of qBittorrent.
      const mark = clearedAt[kind]
      if (!last && mark && restartedSince(got, mark)) forgetClear()
      const next = appendRows(stale ? [] : rows(), got, Math.max(last?.id ?? -1, markOf(kind)), max)
      stale = false
      const top = maxId(got)
      if (top > (last?.id ?? -1)) last = got.find((e) => e.id === top) ?? last
      if (next !== rows()) setRows(next)
      setError(null)
      setLoaded(true)
    } catch (e) {
      setError(asApiError(e))
    }
  }

  function forgetClear() {
    clearedAt[kind] = null
    setCleared(false)
  }

  const refresh = (): Promise<void> => (chain = chain.then(once))

  return {
    rows,
    loaded,
    error,
    cleared,
    start: () => startPolling(refresh, o.every ?? POLL_MS),
    refresh,
    clear() {
      const before = rows()
      const mark = clearedAt[kind]
      const wasCleared = cleared()
      const at = epoch
      if (last && last.id > markOf(kind)) clearedAt[kind] = last
      setRows([])
      setCleared(true)
      return () => {
        // qBittorrent restarted since: the old rows belong to its last run.
        if (epoch !== at) return
        clearedAt[kind] = mark
        setCleared(wasCleared)
        // Entries that came in after the clear stay; the old ones go back in front of them.
        setRows((now) => mergeRows(before, now, max))
      }
    },
  }
}
