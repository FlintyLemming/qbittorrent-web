import { createMemo, createRoot, createSignal } from 'solid-js'
import { createStore, produce } from 'solid-js/store'
import { ApiError } from '~/api/http'
import { mainData } from '~/api/sync'
import { apiAtLeast } from '~/api/version'
import type { Category, MainData, ServerState, Torrent } from '~/api/types'
import { normalizeState } from '~/lib/torrent'

/**
 * The live picture of the server, kept by polling sync/maindata: each answer holds only what changed since the `rid`
 * of the previous one (or everything, when `full_update`). Rows read fields off the store, so a torrent whose speed
 * changed re-renders that cell alone.
 */
export interface SyncState {
  rid: number
  torrents: Record<string, Torrent>
  categories: Record<string, Category>
  tags: string[]
  /** Tracker URL → hashes (API 2.10+; empty on older servers: use each torrent's `tracker`). */
  trackers: Record<string, string[]>
  /** False on servers whose maindata has no `trackers` (before 5.0). */
  hasTrackerMap: boolean
  server: ServerState
  /** The first snapshot has arrived. */
  ready: boolean
  /** The last poll could not reach the server. */
  offline: boolean
}

export const emptyServerState = (): ServerState => ({
  alltime_dl: 0,
  alltime_ul: 0,
  average_time_queue: 0,
  connection_status: 'disconnected',
  dht_nodes: 0,
  dl_info_data: 0,
  dl_info_speed: 0,
  dl_rate_limit: 0,
  free_space_on_disk: -1,
  global_ratio: '0',
  queued_io_jobs: 0,
  queueing: false,
  read_cache_hits: '0',
  read_cache_overload: '0',
  refresh_interval: 1500,
  total_buffers_size: 0,
  total_peer_connections: 0,
  total_queued_size: 0,
  total_wasted_session: 0,
  up_info_data: 0,
  up_info_speed: 0,
  up_rate_limit: 0,
  use_alt_speed_limits: false,
  use_subcategories: false,
  write_cache_overload: '0',
})

export const emptySyncState = (): SyncState => ({
  rid: 0,
  torrents: {},
  categories: {},
  tags: [],
  trackers: {},
  hasTrackerMap: false,
  server: emptyServerState(),
  ready: false,
  offline: false,
})

/** Applies one maindata answer to `s` in place (a store draft or a plain object). */
export function mergeMainData(s: SyncState, d: MainData): void {
  if (d.full_update) {
    s.torrents = {}
    s.categories = {}
    s.tags = []
    s.trackers = {}
  }
  for (const [hash, patch] of Object.entries(d.torrents ?? {})) {
    const { state, ...rest } = patch
    const cur = s.torrents[hash]
    if (cur) {
      for (const [k, v] of Object.entries(rest)) (cur as unknown as Record<string, unknown>)[k] = v
      if (state !== undefined) cur.state = normalizeState(state)
    } else {
      s.torrents[hash] = { ...(rest as Torrent), hash, state: normalizeState(state) }
    }
  }
  for (const hash of d.torrents_removed ?? []) delete s.torrents[hash]

  for (const [name, patch] of Object.entries(d.categories ?? {})) {
    const cur = s.categories[name]
    if (cur) Object.assign(cur, patch)
    else s.categories[name] = { savePath: '', ...patch, name }
  }
  for (const name of d.categories_removed ?? []) delete s.categories[name]

  if (d.tags?.length) {
    const have = new Set(s.tags)
    const add = d.tags.filter((t) => !have.has(t))
    if (add.length) s.tags = [...s.tags, ...add]
  }
  if (d.tags_removed?.length) {
    const gone = new Set(d.tags_removed)
    s.tags = s.tags.filter((t) => !gone.has(t))
  }

  if (d.trackers) {
    s.hasTrackerMap = true
    for (const [url, hashes] of Object.entries(d.trackers)) s.trackers[url] = hashes
  }
  for (const url of d.trackers_removed ?? []) delete s.trackers[url]

  if (d.server_state) Object.assign(s.server, d.server_state)
  s.rid = d.rid
  s.ready = true
}

const [state, setState] = createStore<SyncState>(emptySyncState())

/** Read-only live state. */
export const sync = state

const derived = createRoot(() => {
  const list = createMemo(() => Object.values(state.torrents))
  const categoryList = createMemo(() =>
    Object.values(state.categories).sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true })),
  )
  const tagsSorted = createMemo(() => [...state.tags].sort((a, b) => a.localeCompare(b, undefined, { numeric: true })))
  return { list, categoryList, tagsSorted }
})

/** Every torrent, in no particular order. */
export const torrentList = derived.list
/** Categories sorted by name. */
export const categoryList = derived.categoryList
/** Tags sorted by name. */
export const tagList = derived.tagsSorted
export const torrentByHash = (hash: string): Torrent | undefined => state.torrents[hash]

/** Categories nest ("Linux/Ubuntu"): a server setting before Web API 2.15, always on since (the setting is gone). */
export const subcategoriesOn = (): boolean => state.server.use_subcategories === true || apiAtLeast('2.15.0')

// ---- Polling ----

const [lastError, setLastError] = createSignal<ApiError | null>(null)
/** The error of the last failed poll (null after a good one). */
export { lastError }

let timer: ReturnType<typeof setTimeout> | undefined
let running = false
let inFlight: Promise<void> | null = null
let again: Promise<void> | null = null
let failures = 0

const interval = (): number => {
  const ms = state.server.refresh_interval > 0 ? state.server.refresh_interval : 1500
  const base = Math.min(Math.max(ms, 500), 60_000)
  const hidden = typeof document !== 'undefined' && document.visibilityState === 'hidden'
  // Back off while the server is unreachable (up to 30 s); poll lazily in a background tab.
  const backoff = failures > 0 ? Math.min(30_000, base * 2 ** Math.min(failures, 5)) : base
  return hidden ? Math.max(backoff, 5_000) : backoff
}

async function tick(): Promise<void> {
  try {
    const d = await mainData(state.rid)
    setState(produce((s) => mergeMainData(s, d)))
    if (state.offline) setState('offline', false)
    failures = 0
    setLastError(null)
  } catch (e) {
    failures++
    const err = e instanceof ApiError ? e : new ApiError(0, String(e))
    setLastError(err)
    if (err.status === 0) setState('offline', true)
  }
}

function schedule(): void {
  if (!running) return
  clearTimeout(timer)
  timer = setTimeout(() => void run(), interval())
}

async function run(): Promise<void> {
  if (!running) return
  // A request already under way may have left before the change the caller made: queue one more after it.
  if (inFlight) {
    again ??= inFlight.then(() => {
      again = null
      return run()
    })
    return again
  }
  clearTimeout(timer)
  inFlight = tick().finally(() => {
    inFlight = null
    if (!again) schedule()
  })
  return inFlight
}

const onVisible = () => {
  if (running && document.visibilityState === 'visible') void run()
}

/** Starts polling (from a clean state). Returns the stop function. */
export function startSync(): () => void {
  if (running) return stopSync
  setState(emptySyncState())
  running = true
  failures = 0
  document.addEventListener('visibilitychange', onVisible)
  void run()
  return stopSync
}

export function stopSync(): void {
  running = false
  clearTimeout(timer)
  document.removeEventListener('visibilitychange', onVisible)
}

/** Polls at once (after an action), resolving when the answer is in. */
export function syncNow(): Promise<void> {
  return running ? run() : Promise.resolve()
}

/** Forgets all state and starts over with a full snapshot (rid 0). */
export function resetSync(): void {
  setState(produce((s) => {
    s.rid = 0
  }))
  void syncNow()
}
