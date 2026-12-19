/**
 * The search jobs of this browser tab: one per search tab, kept at module level so the tabs (and the results fetched
 * so far) survive leaving the page and coming back. Their ids are also kept in sessionStorage, so a reload brings the
 * tabs back while qBittorrent still has the jobs. Results are polled only while the page is open (`attach`).
 */
import { createEffect, createRoot, createSignal, on, type Accessor, type Setter } from 'solid-js'
import * as api from '~/api'
import { ApiError } from '~/api/http'
import type { SearchResult, SearchResults } from '~/api/types'
import { errorText } from '~/lib/errors'
import { readJSON, removeKey, writeJSON } from '~/lib/storage'
import { startPolling } from '~/state/poll'
import { auth, expired } from '~/state/session'
import { isGone } from './errors'
import type { ResultRow } from './results'

/**
 * running: the server is searching; stopping: the user asked it to stop; done: it finished by itself; stopped: the user
 * stopped it; failed: polling kept failing; gone: the server no longer has it (deleted elsewhere, or restarted).
 */
export type JobStatus = 'running' | 'stopping' | 'done' | 'stopped' | 'failed' | 'gone'

export interface JobInfo {
  id: number
  pattern: string
  category: string
  plugins: string
}

/** Results from `offset` on (qBittorrent's search/results). */
export type FetchResults = (id: number, offset: number) => Promise<SearchResults>

export const POLL_MS = 1000
/** Polls that may fail in a row (other than "unreachable", which is waited out) before the tab says the search failed. */
export const MAX_FAILURES = 3
const SAVE_KEY = 'qbw.search.jobs'

export class Job implements JobInfo {
  readonly id: number
  readonly pattern: string
  readonly category: string
  readonly plugins: string
  readonly rows: Accessor<ResultRow[]>
  readonly status: Accessor<JobStatus>
  /** Why it failed (status 'failed'). */
  readonly error: Accessor<string>
  /** The last poll could not reach the server; it is retried. */
  readonly offline: Accessor<boolean>
  /** Some result carries a publication date (5.0+ plugins that report one): the table shows the column. */
  readonly hasPubDate: Accessor<boolean>
  /** Still asking the server for results. */
  polling = true
  /** Closed by the user: late answers are dropped. */
  closed = false
  /** Brought back from sessionStorage after a reload: dropped quietly if the server no longer has it. */
  restored = false
  private stopAsked = false
  private busy = false
  private failures = 0
  private readonly setRows: Setter<ResultRow[]>
  private readonly setStatus: Setter<JobStatus>
  private readonly setError: Setter<string>
  private readonly setOffline: Setter<boolean>
  private readonly setHasPubDate: Setter<boolean>

  constructor(info: JobInfo) {
    this.id = info.id
    this.pattern = info.pattern
    this.category = info.category
    this.plugins = info.plugins
    ;[this.rows, this.setRows] = createSignal<ResultRow[]>([])
    ;[this.status, this.setStatus] = createSignal<JobStatus>('running')
    ;[this.error, this.setError] = createSignal('')
    ;[this.offline, this.setOffline] = createSignal(false)
    ;[this.hasPubDate, this.setHasPubDate] = createSignal(false)
  }

  info(): JobInfo {
    return { id: this.id, pattern: this.pattern, category: this.category, plugins: this.plugins }
  }

  private append(results: readonly SearchResult[] | undefined): void {
    if (!Array.isArray(results) || results.length === 0) return
    const base = this.rows().length
    const added = results.map((r, i) => ({ key: String(base + i), r }))
    this.setRows((prev) => prev.concat(added))
    if (!this.hasPubDate() && results.some((r) => typeof r.pubDate === 'number' && r.pubDate > 0)) this.setHasPubDate(true)
  }

  private settle(status: JobStatus): void {
    this.polling = false
    this.setOffline(false)
    this.setStatus(status)
  }

  /**
   * One poll: fetches the results past those already here. Once the server reports the job stopped, one more fetch from
   * the new offset picks up anything recorded in between, and polling ends. Never runs twice at once for a job (two
   * fetches from the same offset would add the same results twice).
   */
  async poll(fetch: FetchResults): Promise<void> {
    if (!this.polling || this.closed || this.busy) return
    this.busy = true
    try {
      const res = await fetch(this.id, this.rows().length)
      if (this.closed) return
      this.append(res.results)
      if (res.status !== 'Running') {
        const rest = await fetch(this.id, this.rows().length)
        if (this.closed) return
        this.append(rest.results)
        this.settle(this.stopAsked ? 'stopped' : 'done')
      }
      this.failures = 0
      this.setOffline(false)
    } catch (e) {
      if (!this.closed) this.fail(e)
    } finally {
      this.busy = false
    }
  }

  private fail(e: unknown): void {
    // 409 "Offset is out of range": the server has fewer results than were read, so its job of this id is not the one
    // these results came from (the server restarted and reused the id). A job's results only ever grow.
    if (isGone(e) || (e instanceof ApiError && e.status === 409)) return this.settle('gone')
    if (e instanceof ApiError && e.status === 0) {
      this.setOffline(true) // unreachable: keep polling until it answers again
      return
    }
    if (++this.failures >= MAX_FAILURES) {
      this.setError(errorText(e))
      this.settle('failed')
    }
  }

  /** The user pressed 停止: the next poll sees the server stop and settles as 'stopped'. */
  async stop(): Promise<void> {
    if (!this.polling || this.stopAsked) return
    this.stopAsked = true
    this.setStatus('stopping')
    try {
      await api.search.stop(this.id)
    } catch (e) {
      if (isGone(e)) return this.settle('gone')
      this.stopAsked = false
      if (this.polling) this.setStatus('running')
      throw e
    }
  }
}

const [jobs, setJobs] = createSignal<Job[]>([])
const [activeId, setActiveId] = createSignal<number | null>(null)
export { jobs }

/** The job whose tab is open (the last one if the remembered id has gone). */
export const activeJob = (): Job | undefined => {
  const list = jobs()
  const id = activeId()
  return list.find((j) => j.id === id) ?? list[list.length - 1]
}

const fetchResults: FetchResults = (id, offset) => api.search.results(id, offset)

interface Saved {
  active: number | null
  jobs: JobInfo[]
}

const isJobInfo = (v: unknown): v is JobInfo => {
  if (!v || typeof v !== 'object') return false
  const o = v as Record<string, unknown>
  return typeof o.id === 'number' && typeof o.pattern === 'string' && typeof o.category === 'string' && typeof o.plugins === 'string'
}

function save(): void {
  const list = jobs()
  if (list.length === 0) return removeKey(SAVE_KEY, 'session')
  writeJSON(SAVE_KEY, { active: activeJob()?.id ?? null, jobs: list.map((j) => j.info()) } satisfies Saved, 'session')
}

export function selectJob(id: number): void {
  setActiveId(id)
  save()
}

/** Starts a search and opens its tab. Rejects with the server's ApiError (409: Python missing, too many searches). */
export async function startSearch(pattern: string, category: string, plugins: string): Promise<Job> {
  const { id } = await api.search.start(pattern, plugins, category)
  const job = new Job({ id, pattern, category, plugins })
  setJobs((l) => [...l.filter((j) => j.id !== id), job])
  setActiveId(id)
  save()
  void job.poll(fetchResults) // the first results without waiting for the next tick
  return job
}

/**
 * The tab to show once `closing` are closed: the active one if it stays, else its nearest neighbour to the right, then
 * to the left; null when none is left.
 */
export function neighbourAfterClose(order: readonly number[], closing: ReadonlySet<number>, active: number | null): number | null {
  const left = order.filter((id) => !closing.has(id))
  if (left.length === 0) return null
  if (active !== null && left.includes(active)) return active
  const at = active === null ? -1 : order.indexOf(active)
  if (at < 0) return left[left.length - 1]!
  return order.slice(at + 1).find((id) => !closing.has(id)) ?? [...order.slice(0, at)].reverse().find((id) => !closing.has(id)) ?? null
}

async function dropOnServer(job: Job): Promise<void> {
  try {
    // search/delete stops a running job too; stopping first also covers servers where it would not.
    if (job.polling) await api.search.stop(job.id).catch(() => undefined)
    await api.search.remove(job.id)
  } catch (e) {
    if (!isGone(e)) throw e
  }
}

/** Closes tabs: they go at once; the jobs are stopped and deleted on the server. Rejects with the first failure. */
export async function closeJobs(list: readonly Job[]): Promise<void> {
  if (list.length === 0) return
  const ids = new Set(list.map((j) => j.id))
  const next = neighbourAfterClose(
    jobs().map((j) => j.id),
    ids,
    activeJob()?.id ?? null,
  )
  for (const j of list) j.closed = true
  setJobs((l) => l.filter((j) => !ids.has(j.id)))
  setActiveId(next)
  save()
  const outcomes = await Promise.allSettled(list.map(dropOnServer))
  const failed = outcomes.find((o): o is PromiseRejectedResult => o.status === 'rejected')
  if (failed) throw failed.reason
}

let restored = false

/** After a reload: the tabs of this browser tab, fetched again from offset 0 (those the server forgot are dropped). */
function restore(): void {
  if (restored) return
  restored = true
  if (jobs().length) return
  const saved = readJSON<Saved | null>(SAVE_KEY, null, 'session')
  const infos = saved && Array.isArray(saved.jobs) ? saved.jobs.filter(isJobInfo) : []
  if (!infos.length) return
  setJobs(
    infos.map((info) => {
      const j = new Job(info)
      j.restored = true
      return j
    }),
  )
  setActiveId(typeof saved?.active === 'number' ? saved.active : null)
}

async function tick(): Promise<void> {
  await Promise.all(jobs().map((j) => j.poll(fetchResults)))
  const forgotten = jobs().filter((j) => j.restored && j.status() === 'gone' && j.rows().length === 0)
  if (forgotten.length) {
    const ids = new Set(forgotten.map((j) => j.id))
    setActiveId(neighbourAfterClose(jobs().map((j) => j.id), ids, activeJob()?.id ?? null))
    setJobs((l) => l.filter((j) => !ids.has(j.id)))
    save()
  }
}

/** Polls the running jobs while the page is open; returns the stop function (for onCleanup). */
export function attach(): () => void {
  restore()
  return startPolling(tick, POLL_MS)
}

/** Forgets every tab (signing out): the server's jobs are left to it, as nothing can be sent once signed out. */
export function resetJobs(): void {
  for (const j of jobs()) j.closed = true
  setJobs([])
  setActiveId(null)
  removeKey(SAVE_KEY, 'session')
  restored = true
}

// Signing out on purpose clears the tabs (whoever signs in next should not see them); an expired session keeps them.
createRoot(() =>
  createEffect(
    on(
      auth,
      (a) => {
        if (a === 'out' && !expired()) resetJobs()
      },
      { defer: true },
    ),
  ),
)
