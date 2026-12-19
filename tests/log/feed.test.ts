import { afterEach, describe, expect, it, vi } from 'vitest'
import { ApiError } from '~/api/http'
import type { LogEntry } from '~/api/types'
import { createLogFeed, resetClearMarks } from '~/pages/log/feed'

/** An entry of a run of qBittorrent: each run (start) writes its own messages at its own times. */
const entry = (id: number, run = 0): LogEntry => ({ id, type: 1, message: run ? `m${id} (run ${run})` : `m${id}`, timestamp: 1_766_000_000 + run * 100_000 + id })

/** A fake qBittorrent log: answers like log/main, with the entries after last_known_id (at most `keep` of them). */
function fakeServer(initial: number[], keep = Infinity) {
  let run = 0
  let log = initial.map((id) => entry(id))
  const calls: number[] = []
  const fetch = vi.fn(async (lastId: number) => {
    calls.push(lastId)
    return log.filter((e) => e.id > lastId)
  })
  const trim = () => (log = log.slice(Math.max(0, log.length - keep)))
  return {
    fetch,
    calls,
    add: (...ids: number[]) => {
      log = log.concat(ids.map((id) => entry(id, run)))
      trim()
    },
    restart: (...ids: number[]) => {
      run++
      log = ids.map((id) => entry(id, run))
    },
  }
}

const ids = (rs: readonly LogEntry[]) => rs.map((r) => r.id)

afterEach(() => resetClearMarks())

describe('log feed', () => {
  it('asks for everything first, then only what came after the last id', async () => {
    const srv = fakeServer([0, 1, 2])
    const feed = createLogFeed<LogEntry>('main', srv.fetch)
    expect(feed.loaded()).toBe(false)
    await feed.refresh()
    expect(feed.loaded()).toBe(true)
    expect(ids(feed.rows())).toEqual([0, 1, 2])
    srv.add(3, 4)
    await feed.refresh()
    expect(ids(feed.rows())).toEqual([0, 1, 2, 3, 4])
    // From the last entry seen (it comes back, which shows the server is the same one).
    expect(srv.calls).toEqual([-1, 1])
    srv.add(5)
    await feed.refresh()
    await feed.refresh()
    expect(ids(feed.rows())).toEqual([0, 1, 2, 3, 4, 5])
    expect(srv.calls).toEqual([-1, 1, 3, 4])
  })

  it('does not overlap requests, so no id is asked for twice', async () => {
    const srv = fakeServer([0, 1])
    const feed = createLogFeed<LogEntry>('main', srv.fetch)
    await Promise.all([feed.refresh(), feed.refresh()])
    expect(srv.calls).toEqual([-1, 0])
    expect(ids(feed.rows())).toEqual([0, 1])
  })

  it('keeps at most `max` rows', async () => {
    const srv = fakeServer([0, 1, 2, 3, 4, 5])
    const feed = createLogFeed<LogEntry>('main', srv.fetch, { max: 4 })
    await feed.refresh()
    expect(ids(feed.rows())).toEqual([2, 3, 4, 5])
    srv.add(6)
    await feed.refresh()
    expect(ids(feed.rows())).toEqual([3, 4, 5, 6])
  })

  it('clears the view, keeps polling from the last id, and undoes', async () => {
    const srv = fakeServer([0, 1, 2])
    const feed = createLogFeed<LogEntry>('main', srv.fetch)
    await feed.refresh()
    const undo = feed.clear()
    expect(feed.rows()).toEqual([])
    expect(feed.cleared()).toBe(true)
    srv.add(3)
    await feed.refresh()
    expect(ids(feed.rows())).toEqual([3])
    undo()
    expect(ids(feed.rows())).toEqual([0, 1, 2, 3])
    expect(feed.cleared()).toBe(false)
  })

  it('remembers a clear when the page is opened again', async () => {
    const srv = fakeServer([0, 1, 2])
    const first = createLogFeed<LogEntry>('main', srv.fetch)
    await first.refresh()
    first.clear()
    srv.add(3)
    const again = createLogFeed<LogEntry>('main', srv.fetch)
    expect(again.cleared()).toBe(true)
    await again.refresh()
    expect(ids(again.rows())).toEqual([3])
    // The other log has a mark of its own.
    const peers = createLogFeed<LogEntry>('peers', srv.fetch)
    await peers.refresh()
    expect(ids(peers.rows())).toEqual([0, 1, 2, 3])
  })

  it('forgets the clear when the server restarted and numbers from 0 again', async () => {
    const srv = fakeServer([0, 1, 2, 3, 4, 5])
    const first = createLogFeed<LogEntry>('main', srv.fetch)
    await first.refresh()
    first.clear()
    srv.restart(0, 1)
    const again = createLogFeed<LogEntry>('main', srv.fetch)
    await again.refresh()
    expect(ids(again.rows())).toEqual([0, 1])
    expect(again.cleared()).toBe(false)
  })

  it('keeps the newest 10 000 rows of a long log', async () => {
    const srv = fakeServer(Array.from({ length: 10_050 }, (_, i) => i))
    const feed = createLogFeed<LogEntry>('main', srv.fetch)
    await feed.refresh()
    expect(feed.rows()).toHaveLength(10_000)
    expect(feed.rows()[0]!.id).toBe(50)
    srv.add(10_050, 10_051)
    await feed.refresh()
    expect(feed.rows()).toHaveLength(10_000)
    expect(feed.rows()[0]!.id).toBe(52)
    expect(feed.rows()[9_999]!.id).toBe(10_051)
  })

  it('starts over when qBittorrent restarted with a shorter log', async () => {
    const srv = fakeServer([0, 1, 2, 3, 4, 5])
    const feed = createLogFeed<LogEntry>('main', srv.fetch)
    await feed.refresh()
    srv.restart(0, 1)
    await feed.refresh()
    // Not frozen until the new ids pass 5, and not missing the new run's start either.
    expect(ids(feed.rows())).toEqual([0, 1])
    expect(feed.rows()[0]!.message).toBe('m0 (run 1)')
    srv.add(2)
    await feed.refresh()
    expect(ids(feed.rows())).toEqual([0, 1, 2])
    expect(srv.calls).toEqual([-1, 4, -1, 0])
  })

  it('starts over when qBittorrent restarted and already wrote past the last id', async () => {
    const srv = fakeServer([0, 1, 2])
    const feed = createLogFeed<LogEntry>('main', srv.fetch)
    await feed.refresh()
    srv.restart(0, 1, 2, 3, 4)
    await feed.refresh()
    expect(ids(feed.rows())).toEqual([0, 1, 2, 3, 4])
    expect(feed.rows().every((e) => e.message.endsWith('(run 1)'))).toBe(true)
  })

  it('goes on when more came in than the server keeps', async () => {
    const srv = fakeServer([0, 1, 2], 3)
    const feed = createLogFeed<LogEntry>('main', srv.fetch)
    await feed.refresh()
    srv.add(3, 4, 5, 6, 7) // the server keeps 5, 6, 7: entry 2 is gone
    await feed.refresh()
    expect(ids(feed.rows())).toEqual([0, 1, 2, 5, 6, 7])
  })

  it('forgets a clear, and its undo, when qBittorrent restarted', async () => {
    const srv = fakeServer([0, 1, 2, 3])
    const feed = createLogFeed<LogEntry>('main', srv.fetch)
    await feed.refresh()
    const undo = feed.clear()
    srv.restart(0, 1, 2, 3, 4, 5)
    await feed.refresh()
    // Entries 0–3 of the new run were never seen: the old mark must not hide them.
    expect(ids(feed.rows())).toEqual([0, 1, 2, 3, 4, 5])
    expect(feed.cleared()).toBe(false)
    undo()
    expect(feed.rows().every((e) => e.message.endsWith('(run 1)'))).toBe(true)
    expect(feed.rows()).toHaveLength(6)
  })

  it('forgets a clear made before a restart when the page is opened again', async () => {
    const srv = fakeServer([0, 1, 2])
    const first = createLogFeed<LogEntry>('main', srv.fetch)
    await first.refresh()
    first.clear()
    // The new run has already written more entries than the cleared mark.
    srv.restart(0, 1, 2, 3, 4)
    const again = createLogFeed<LogEntry>('main', srv.fetch)
    await again.refresh()
    expect(ids(again.rows())).toEqual([0, 1, 2, 3, 4])
    expect(again.cleared()).toBe(false)
  })

  it('keeps the old rows on screen when the new log could not be fetched after a restart', async () => {
    const srv = fakeServer([0, 1, 2])
    let down = false
    const feed = createLogFeed<LogEntry>('main', async (last) => {
      if (down && last < 0) throw new ApiError(0, 'Failed to fetch')
      return srv.fetch(last)
    })
    await feed.refresh()
    srv.restart(0)
    down = true
    await feed.refresh()
    expect(feed.error()?.status).toBe(0)
    expect(ids(feed.rows())).toEqual([0, 1, 2])
    down = false
    srv.add(1)
    await feed.refresh()
    // The next answer replaces them rather than merging into them.
    expect(ids(feed.rows())).toEqual([0, 1])
    expect(feed.rows()[0]!.message).toBe('m0 (run 1)')
  })

  it('reports failures and recovers', async () => {
    let fail: ApiError | null = new ApiError(0, 'Failed to fetch')
    const feed = createLogFeed<LogEntry>('main', async () => {
      if (fail) throw fail
      return [entry(0)]
    })
    await feed.refresh()
    expect(feed.error()?.status).toBe(0)
    expect(feed.loaded()).toBe(false)
    fail = null
    await feed.refresh()
    expect(feed.error()).toBeNull()
    expect(ids(feed.rows())).toEqual([0])
  })

  it('treats an answer that is not a list as a bad reply', async () => {
    const feed = createLogFeed<LogEntry>('main', async () => ({ oops: true }))
    await feed.refresh()
    expect(feed.error()?.message).toBe('bad_json')
  })
})
