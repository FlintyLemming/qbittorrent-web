import { describe, expect, it, vi } from 'vitest'
import type { SearchResults } from '~/api/types'

const search = vi.hoisted(() => ({ start: vi.fn(), stop: vi.fn(), remove: vi.fn(), results: vi.fn() }))
vi.mock('~/api', () => ({ search }))

const one: SearchResults = {
  status: 'Stopped',
  total: 1,
  results: [{ descrLink: '', fileName: 'kept', fileSize: 1, fileUrl: 'magnet:?dn=kept', nbLeechers: 0, nbSeeders: 1, siteUrl: '' }],
}

describe('after a reload', () => {
  it('brings the tabs back from sessionStorage, reads them from offset 0, and quietly drops those the server forgot', async () => {
    sessionStorage.setItem(
      'qbw.search.jobs',
      JSON.stringify({
        active: 2,
        jobs: [
          { id: 1, pattern: 'kept', category: 'all', plugins: 'enabled' },
          { id: 2, pattern: 'forgotten', category: 'all', plugins: 'enabled' },
          { id: 'bad', pattern: 3 },
        ],
      }),
    )
    vi.resetModules() // a fresh module, as after a reload (its ApiError class too)
    const { ApiError } = await import('~/api/http')
    const { activeJob, attach, jobs } = await import('~/pages/search/jobs')
    search.results.mockImplementation((id: number, offset: number) =>
      id === 1 ? Promise.resolve({ ...one, results: one.results.slice(offset) }) : Promise.reject(new ApiError(404, 'Not Found')),
    )
    const stop = attach()
    try {
      expect(jobs().map((j) => j.pattern)).toEqual(['kept', 'forgotten'])
      await vi.waitFor(() => expect(jobs().map((j) => j.pattern)).toEqual(['kept']))
      expect(search.results).toHaveBeenCalledWith(1, 0)
      expect(activeJob()?.id).toBe(1) // the open tab was the forgotten one: its neighbour opens
      expect(jobs()[0]!.rows().map((x) => x.r.fileName)).toEqual(['kept'])
      expect(JSON.parse(sessionStorage.getItem('qbw.search.jobs') ?? '{}')).toMatchObject({ active: 1, jobs: [{ id: 1 }] })
    } finally {
      stop()
    }
  })
})
