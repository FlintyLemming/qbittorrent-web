/**
 * Transport for the qBittorrent Web API v2. Requests go to `api/v2/` relative to the page, so the app works at the
 * server's root, as an alternative WebUI, and under a reverse proxy's sub-path alike. The session lives in qBittorrent's
 * SID cookie; a 403 on any call but login means it has ended (or this IP is banned), and is reported to the handler
 * set by src/state/session.ts.
 */

export type Params = Record<string, string | number | boolean | undefined | null>

export class ApiError extends Error {
  /** HTTP status; 0 when the server could not be reached. */
  readonly status: number
  constructor(status: number, message: string) {
    super(message)
    this.name = 'ApiError'
    this.status = status
  }
}

let forbiddenHandler: ((path: string) => void) | null = null

/** Called with the path of any request answered 403 (other than auth/*). */
export function setForbiddenHandler(fn: ((path: string) => void) | null): void {
  forbiddenHandler = fn
}

let baseUrl: string | null = null

/** Absolute URL of the API root ("…/api/v2/"). Overridable for tests. */
export function apiBase(): string {
  if (baseUrl === null) {
    const href = typeof document !== 'undefined' ? document.baseURI : 'http://localhost/'
    baseUrl = new URL('api/v2/', href).href
  }
  return baseUrl
}

export function setApiBase(url: string | null): void {
  baseUrl = url
}

function encode(params: Params | undefined): URLSearchParams {
  const qs = new URLSearchParams()
  for (const [k, v] of Object.entries(params ?? {})) {
    if (v === undefined || v === null) continue
    qs.set(k, typeof v === 'boolean' ? String(v) : String(v))
  }
  return qs
}

/** The URL of an API path with its query (for links the browser follows itself). */
export function apiUrl(path: string, params?: Params): string {
  const qs = encode(params).toString()
  return apiBase() + path + (qs ? '?' + qs : '')
}

async function send(path: string, init: RequestInit): Promise<Response> {
  let res: Response
  try {
    res = await fetch(path.startsWith('http') ? path : apiBase() + path, { credentials: 'same-origin', ...init })
  } catch (e) {
    throw new ApiError(0, e instanceof Error ? e.message : String(e))
  }
  if (!res.ok) {
    const text = await res.text().catch(() => '')
    if (res.status === 403 && !path.startsWith('auth/')) forbiddenHandler?.(path)
    // An empty body says nothing but the status; the reason phrase ("Not Found") would reach the UI untranslated.
    throw new ApiError(res.status, text.trim() || `HTTP ${res.status}`)
  }
  return res
}

async function readJSON<T>(res: Response): Promise<T> {
  const text = await res.text()
  try {
    return JSON.parse(text) as T
  } catch {
    throw new ApiError(res.status, 'bad_json')
  }
}

export async function getText(path: string, params?: Params, signal?: AbortSignal): Promise<string> {
  const qs = encode(params).toString()
  const res = await send(path + (qs ? '?' + qs : ''), { method: 'GET', signal })
  return res.text()
}

export async function getJSON<T>(path: string, params?: Params, signal?: AbortSignal): Promise<T> {
  const qs = encode(params).toString()
  return readJSON<T>(await send(path + (qs ? '?' + qs : ''), { method: 'GET', signal }))
}

/** Form-encoded POST; resolves to the response text ("Ok.", "" or a message). */
export async function post(path: string, params?: Params, signal?: AbortSignal): Promise<string> {
  const res = await send(path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8' },
    body: encode(params).toString(),
    signal,
  })
  return res.text()
}

export async function postJSON<T>(path: string, params?: Params, signal?: AbortSignal): Promise<T> {
  return readJSON<T>(
    await send(path, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8' },
      body: encode(params).toString(),
      signal,
    }),
  )
}

/** Multipart POST (torrent file uploads). */
export async function postForm(path: string, form: FormData, signal?: AbortSignal): Promise<string> {
  const res = await send(path, { method: 'POST', body: form, signal })
  return res.text()
}

/** POST that answers with a file (torrents/export). */
export async function postBlob(path: string, params?: Params): Promise<Blob> {
  const res = await send(path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8' },
    body: encode(params).toString(),
  })
  return res.blob()
}

/** Joins hashes the way the API takes them ("h1|h2"); an empty list would mean nothing, so callers check first. */
export const joinHashes = (hashes: readonly string[] | 'all'): string => (hashes === 'all' ? 'all' : hashes.join('|'))
