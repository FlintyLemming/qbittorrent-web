import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ApiError } from '~/api/http'
import type { SearchResult, SearchResults } from '~/api/types'

const search = vi.hoisted(() => ({
  start: vi.fn(),
  stop: vi.fn(),
  remove: vi.fn(),
  results: vi.fn(),
}))
vi.mock('~/api', () => ({ search }))

const { Job, MAX_FAILURES, activeJob, closeJobs, jobs, neighbourAfterClose, resetJobs, selectJob, startSearch } = await import('~/pages/search/jobs')

const res = (name: string): SearchResult => ({
  descrLink: '',
  fileName: name,
  fileSize: 1,
  fileUrl: `magnet:?dn=${name}`,
  nbLeechers: 0,
  nbSeeders: 1,
  siteUrl: 'https://site.example',
})
const answer = (names: string[], status: 'Running' | 'Stopped' = 'Running', extra: Partial<SearchResult> = {}): SearchResults => ({
  results: names.map((n) => ({ ...res(n), ...extra })),
  status,
  total: names.length,
})

beforeEach(() => {
  vi.resetAllMocks()
  search.stop.mockResolvedValue('')
  search.remove.mockResolvedValue('')
  resetJobs()
  sessionStorage.clear()
})
afterEach(() => resetJobs())

describe('Job.poll', () => {
  it('fetches incrementally, then once more after the server stops', async () => {
    const job = new Job({ id: 7, pattern: 'ubuntu', category: 'all', plugins: 'enabled' })
    const fetch = vi
      .fn<(id: number, offset: number) => Promise<SearchResults>>()
      .mockResolvedValueOnce(answer(['a', 'b']))
      .mockResolvedValueOnce(answer(['c'], 'Stopped', { pubDate: 1700000000 }))
      .mockResolvedValueOnce(answer(['d'], 'Stopped'))
    await job.poll(fetch)
    expect(job.rows().map((x) => x.key)).toEqual(['0', '1'])
    expect(job.status()).toBe('running')
    expect(job.hasPubDate()).toBe(false)
    await job.poll(fetch)
    expect(fetch.mock.calls).toEqual([
      [7, 0],
      [7, 2],
      [7, 3],
    ])
    expect(job.rows().map((x) => x.r.fileName)).toEqual(['a', 'b', 'c', 'd'])
    expect(job.status()).toBe('done')
    expect(job.hasPubDate()).toBe(true)
    expect(job.polling).toBe(false)
    await job.poll(fetch)
    expect(fetch).toHaveBeenCalledTimes(3)
  })

  it('never fetches twice at once (no duplicate results)', async () => {
    const job = new Job({ id: 1, pattern: 'x', category: 'all', plugins: 'all' })
    let release!: (v: SearchResults) => void
    const fetch = vi.fn(() => new Promise<SearchResults>((r) => (release = r)))
    const first = job.poll(fetch)
    await job.poll(fetch)
    release(answer(['a']))
    await first
    expect(fetch).toHaveBeenCalledTimes(1)
    expect(job.rows()).toHaveLength(1)
  })

  it('waits out an unreachable server, gives up after repeated errors, and knows a deleted job', async () => {
    const job = new Job({ id: 2, pattern: 'x', category: 'all', plugins: 'all' })
    await job.poll(() => Promise.reject(new ApiError(0, 'Failed to fetch')))
    expect(job.offline()).toBe(true)
    expect(job.polling).toBe(true)
    for (let i = 0; i < MAX_FAILURES; i++) await job.poll(() => Promise.reject(new ApiError(500, 'boom')))
    expect(job.status()).toBe('failed')
    expect(job.error()).toBe('请求失败（HTTP 500）') // a 5xx's body says nothing to a person (~/lib/errors)

    const gone = new Job({ id: 3, pattern: 'y', category: 'all', plugins: 'all' })
    await gone.poll(() => Promise.reject(new ApiError(404, 'Not Found')))
    expect(gone.status()).toBe('gone')
  })

  it('knows a job the server replaced (409: offset out of range) as gone, keeping the results read', async () => {
    const job = new Job({ id: 6, pattern: 'x', category: 'all', plugins: 'all' })
    await job.poll(() => Promise.resolve(answer(['a', 'b'])))
    await job.poll(() => Promise.reject(new ApiError(409, 'Offset is out of range')))
    expect(job.status()).toBe('gone')
    expect(job.polling).toBe(false)
    expect(job.rows()).toHaveLength(2)
  })

  it('stops: settles as stopped once the server says so; restores the state when refused', async () => {
    const job = new Job({ id: 4, pattern: 'x', category: 'all', plugins: 'all' })
    await job.stop()
    expect(search.stop).toHaveBeenCalledWith(4)
    expect(job.status()).toBe('stopping')
    await job.poll(() => Promise.resolve(answer([], 'Stopped')))
    expect(job.status()).toBe('stopped')

    const other = new Job({ id: 5, pattern: 'x', category: 'all', plugins: 'all' })
    search.stop.mockRejectedValueOnce(new ApiError(500, 'nope'))
    await expect(other.stop()).rejects.toThrow('nope')
    expect(other.status()).toBe('running')
  })
})

describe('tabs', () => {
  it('picks the neighbour of a closed tab', () => {
    expect(neighbourAfterClose([1, 2, 3], new Set([2]), 2)).toBe(3)
    expect(neighbourAfterClose([1, 2, 3], new Set([3]), 3)).toBe(2)
    expect(neighbourAfterClose([1, 2, 3], new Set([2, 3]), 2)).toBe(1)
    expect(neighbourAfterClose([1, 2, 3], new Set([1]), 3)).toBe(3)
    expect(neighbourAfterClose([1, 2, 3], new Set([1, 2, 3]), 1)).toBeNull()
    expect(neighbourAfterClose([1, 2], new Set([1]), null)).toBe(2)
  })

  it('opens a tab per search, remembers them for a reload, and closes them on the server', async () => {
    search.start.mockResolvedValueOnce({ id: 11 }).mockResolvedValueOnce({ id: 12 })
    search.results.mockResolvedValue(answer([], 'Running'))
    await startSearch('ubuntu', 'all', 'enabled')
    await startSearch('debian', 'software', 'all')
    expect(search.start).toHaveBeenNthCalledWith(1, 'ubuntu', 'enabled', 'all')
    expect(jobs().map((j) => j.id)).toEqual([11, 12])
    expect(activeJob()?.id).toBe(12)
    selectJob(11)
    expect(activeJob()?.pattern).toBe('ubuntu')
    expect(JSON.parse(sessionStorage.getItem('qbw.search.jobs') ?? '{}')).toMatchObject({ active: 11, jobs: [{ id: 11 }, { id: 12 }] })

    await closeJobs([jobs()[0]!])
    expect(search.stop).toHaveBeenCalledWith(11) // it was still running
    expect(search.remove).toHaveBeenCalledWith(11)
    expect(jobs().map((j) => j.id)).toEqual([12])
    expect(activeJob()?.id).toBe(12)
  })

  it('treats a job the server already forgot as closed', async () => {
    search.start.mockResolvedValueOnce({ id: 21 })
    search.results.mockResolvedValue(answer([], 'Stopped'))
    const job = await startSearch('x', 'all', 'all')
    search.remove.mockRejectedValueOnce(new ApiError(404, ''))
    await expect(closeJobs([job])).resolves.toBeUndefined()
    search.start.mockResolvedValueOnce({ id: 22 })
    const next = await startSearch('y', 'all', 'all')
    search.remove.mockRejectedValueOnce(new ApiError(500, 'locked'))
    await expect(closeJobs([next])).rejects.toThrow('locked')
    expect(jobs()).toHaveLength(0)
  })

  it('passes the 409 of a refused search on', async () => {
    search.start.mockRejectedValueOnce(new ApiError(409, 'Python must be installed to use the Search Engine.'))
    await expect(startSearch('x', 'all', 'all')).rejects.toMatchObject({ status: 409 })
    expect(jobs()).toHaveLength(0)
  })
})
