import { vi } from 'vitest'

export interface Call {
  method: string
  path: string
  query: URLSearchParams
  body: URLSearchParams
}

type Handler = (call: Call) => unknown

/**
 * Stands in for qBittorrent: `fetch` answers from `routes` (path after api/v2/ → JSON or text), 404 for anything else.
 * Returns the calls made, in order.
 */
export function fakeServer(routes: Record<string, Handler>): Call[] {
  const calls: Call[] = []
  vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(String(input))
    const call: Call = {
      method: init?.method ?? 'GET',
      path: url.pathname.replace(/^.*\/api\/v2\//, ''),
      query: url.searchParams,
      body: new URLSearchParams(typeof init?.body === 'string' ? init.body : ''),
    }
    calls.push(call)
    const h = routes[call.path]
    if (!h) return new Response('Not Found', { status: 404 })
    const v = await h(call)
    if (v instanceof Response) return v
    return new Response(typeof v === 'string' ? v : JSON.stringify(v), { status: 200 })
  })
  return calls
}
