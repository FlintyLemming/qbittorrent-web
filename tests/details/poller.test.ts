import { createRoot, createSignal } from 'solid-js'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { clearPollCache, createPolled, type Polled } from '~/pages/torrents/details/poller'

const flush = async () => {
  for (let i = 0; i < 5; i++) await Promise.resolve()
}

afterEach(() => {
  vi.useRealTimers()
  clearPollCache()
})

/** A load whose answers the test hands out one by one. */
function deferredLoad() {
  const calls: { hash: string; signal: AbortSignal; resolve: (v: string) => void; reject: (e: unknown) => void }[] = []
  const load = (hash: string, signal: AbortSignal) =>
    new Promise<string>((resolve, reject) => {
      calls.push({ hash, signal, resolve, reject })
    })
  return { calls, load }
}

describe('createPolled', () => {
  it('drops an answer for a hash no longer shown, and aborts its request', async () => {
    const { calls, load } = deferredLoad()
    const [hash, setHash] = createSignal('a')
    let p!: Polled<string>
    const dispose = createRoot((d) => {
      p = createPolled({ hash, load, every: () => 60_000 })
      return d
    })
    await flush()
    expect(calls.map((c) => c.hash)).toEqual(['a'])
    expect(p.loading()).toBe(true)

    setHash('b')
    await flush()
    expect(calls[0]!.signal.aborted).toBe(true)
    calls[0]!.resolve('late answer for a')
    await flush()
    expect(p.data()).toBeUndefined()

    calls[1]!.resolve('B')
    await flush()
    expect(p.data()).toBe('B')
    expect(p.loading()).toBe(false)
    dispose()
  })

  it('runs a refresh asked for during a request after it, never two at once', async () => {
    const { calls, load } = deferredLoad()
    let p!: Polled<string>
    const dispose = createRoot((d) => {
      p = createPolled({ hash: () => 'h', load, every: () => 60_000 })
      return d
    })
    await flush()
    const done = p.refresh()
    await flush()
    expect(calls).toHaveLength(1)
    calls[0]!.resolve('1')
    await flush()
    expect(calls).toHaveLength(2)
    calls[1]!.resolve('2')
    await done
    expect(p.data()).toBe('2')
    dispose()
  })

  it('reports errors in words, keeps the last data, and stops polling once disposed', async () => {
    vi.useFakeTimers()
    let n = 0
    const load = vi.fn(async () => {
      n++
      if (n === 2) throw new TypeError('boom')
      return `v${n}`
    })
    let p!: Polled<string>
    const dispose = createRoot((d) => {
      p = createPolled({ hash: () => 'h', load, every: () => 1000 })
      return d
    })
    await vi.advanceTimersByTimeAsync(0)
    expect(p.data()).toBe('v1')
    await vi.advanceTimersByTimeAsync(1000)
    expect(p.error()).toBe('boom')
    expect(p.data()).toBe('v1')
    await vi.advanceTimersByTimeAsync(1000)
    expect(p.error()).toBeNull()
    expect(p.data()).toBe('v3')
    dispose()
    const before = load.mock.calls.length
    await vi.advanceTimersByTimeAsync(5000)
    expect(load.mock.calls.length).toBe(before)
  })

  it('passes the previous value for the hash to the load (incremental APIs) and shows a cached one at once', async () => {
    const seen: (string | undefined)[] = []
    const load = async (_h: string, _s: AbortSignal, prev: string | undefined) => {
      seen.push(prev)
      return (prev ?? '') + 'x'
    }
    let p!: Polled<string>
    const dispose = createRoot((d) => {
      p = createPolled({ hash: () => 'h', load, every: () => 60_000, cache: 'test' })
      return d
    })
    await flush()
    await p.refresh()
    expect(seen).toEqual([undefined, 'x'])
    expect(p.data()).toBe('xx')
    dispose()

    let q!: Polled<string>
    const dispose2 = createRoot((d) => {
      q = createPolled({ hash: () => 'h', load: () => new Promise<string>(() => {}), every: () => 60_000, cache: 'test' })
      return d
    })
    expect(q.data()).toBe('xx')
    expect(q.loading()).toBe(false)
    dispose2()
  })
})
