/**
 * Request and response plumbing for the mock: reading parameters the way qBittorrent does (a GET's from the query
 * string, a POST's from its url-encoded or multipart body only), typed parameter access that answers 400 like the
 * real server, and replies.
 */
import type { IncomingMessage, ServerResponse } from 'node:http'
import { boundaryOf, MultipartError, parseMultipart, type UploadedFile } from './multipart'

/** An error with the status and plain-text body qBittorrent would answer. */
export class HttpError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message)
    this.name = 'HttpError'
  }
}

export const badRequest = (msg = 'Bad Request'): HttpError => new HttpError(400, msg)
export const notFound = (msg = 'Not Found'): HttpError => new HttpError(404, msg)
export const conflict = (msg: string): HttpError => new HttpError(409, msg)

/** Request parameters with qBittorrent's parsing rules (booleans are "true"/"false", lists split on a separator). */
export class Params {
  private readonly map = new Map<string, string>()

  constructor(entries: Iterable<[string, string]> = []) {
    for (const [k, v] of entries) this.map.set(k, v)
  }

  has(key: string): boolean {
    return this.map.has(key)
  }

  get(key: string): string | undefined {
    return this.map.get(key)
  }

  /** The value, or 400 when it is missing (qBittorrent's "requireParams"). */
  need(key: string): string {
    const v = this.map.get(key)
    if (v === undefined) throw badRequest(`Missing required parameter: ${key}`)
    return v
  }

  /** true/false, undefined when absent; 400 for anything else. */
  bool(key: string): boolean | undefined {
    const v = this.map.get(key)
    if (v === undefined || v === '') return undefined
    const s = v.trim().toLowerCase()
    if (s === 'true' || s === '1') return true
    if (s === 'false' || s === '0') return false
    throw badRequest(`Invalid boolean for ${key}: ${v}`)
  }

  needBool(key: string): boolean {
    const b = this.bool(key)
    if (b === undefined) throw badRequest(`Missing required parameter: ${key}`)
    return b
  }

  /** A number, undefined when absent or empty; 400 when it does not parse. */
  num(key: string): number | undefined {
    const v = this.map.get(key)
    if (v === undefined || v.trim() === '') return undefined
    const n = Number(v)
    if (!Number.isFinite(n)) throw badRequest(`Invalid number for ${key}: ${v}`)
    return n
  }

  needNum(key: string): number {
    const n = this.num(key)
    if (n === undefined) throw badRequest(`Missing required parameter: ${key}`)
    return n
  }

  /** Non-empty items of a separated list ("a|b", "x\ny"). */
  list(key: string, sep: string | RegExp): string[] {
    const v = this.map.get(key)
    if (!v) return []
    return v
      .split(sep)
      .map((s) => s.trim())
      .filter(Boolean)
  }
}

export interface ParsedRequest {
  method: string
  /** Path after "/api/v2/" ("torrents/info"). */
  path: string
  params: Params
  files: UploadedFile[]
  cookies: Record<string, string>
  remote: string
}

/** Reads the body up to `limit` bytes (413 beyond). */
export function readBody(req: IncomingMessage, limit: number): Promise<Uint8Array> {
  return new Promise((resolve, reject) => {
    const chunks: Uint8Array[] = []
    let size = 0
    req.on('data', (c: Uint8Array) => {
      size += c.length
      if (size > limit) {
        reject(new HttpError(413, 'Payload Too Large'))
        req.destroy()
        return
      }
      chunks.push(c)
    })
    req.on('end', () => resolve(Buffer.concat(chunks)))
    req.on('error', reject)
  })
}

export function parseCookies(header: string | undefined): Record<string, string> {
  const out: Record<string, string> = {}
  for (const part of (header ?? '').split(';')) {
    const i = part.indexOf('=')
    if (i > 0) out[part.slice(0, i).trim()] = part.slice(i + 1).trim()
  }
  return out
}

export async function parseRequest(req: IncomingMessage, url: URL, limit: number): Promise<ParsedRequest> {
  const method = (req.method ?? 'GET').toUpperCase()
  // qBittorrent ignores a POST's query string.
  const entries: [string, string][] = method === 'POST' ? [] : [...url.searchParams.entries()]
  let files: UploadedFile[] = []
  if (method === 'POST') {
    const body = await readBody(req, limit)
    const type = req.headers['content-type']
    const boundary = boundaryOf(type)
    if (!boundary && /^\s*multipart\//i.test(type ?? '')) throw badRequest('Missing multipart boundary')
    if (boundary) {
      try {
        const mp = parseMultipart(body, boundary)
        entries.push(...mp.fields)
        files = mp.files
      } catch (e) {
        throw badRequest(e instanceof MultipartError ? e.message : 'Malformed multipart body')
      }
    } else if (body.length) {
      entries.push(...new URLSearchParams(new TextDecoder().decode(body)).entries())
    }
  }
  return {
    method,
    path: url.pathname.replace(/^\/api\/v2\//, ''),
    params: new Params(entries),
    files,
    cookies: parseCookies(req.headers.cookie),
    remote: req.socket?.remoteAddress ?? '127.0.0.1',
  }
}

// ---- Replies ----

export type Reply =
  | { kind: 'text'; status: number; body: string; headers?: Record<string, string> }
  | { kind: 'json'; status: number; body: unknown; headers?: Record<string, string> }
  | { kind: 'bytes'; status: number; body: Uint8Array; type: string; headers?: Record<string, string> }

/** 200 with an empty body: what qBittorrent answers to most actions. */
export const ok = (): Reply => ({ kind: 'text', status: 200, body: '' })
/** 204 No Content: what Web API 2.11.8+ answers when an action sets no result at all. */
export const noContent = (): Reply => ({ kind: 'text', status: 204, body: '' })
export const text = (body: string, status = 200): Reply => ({ kind: 'text', status, body })
export const json = (body: unknown, status = 200): Reply => ({ kind: 'json', status, body })
export const bytes = (body: Uint8Array, type: string, headers?: Record<string, string>): Reply => ({ kind: 'bytes', status: 200, body, type, headers })

export function send(res: ServerResponse, r: Reply): void {
  let payload: Uint8Array | string
  let type: string
  if (r.kind === 'json') {
    payload = JSON.stringify(r.body)
    type = 'application/json'
  } else if (r.kind === 'text') {
    payload = r.body
    type = 'text/plain; charset=UTF-8'
  } else {
    payload = r.body
    type = r.type
  }
  res.statusCode = r.status
  res.setHeader('Cache-Control', 'no-store')
  res.setHeader('X-Content-Type-Options', 'nosniff')
  for (const [k, v] of Object.entries(r.headers ?? {})) res.setHeader(k, v)
  if (r.status === 204) {
    // No body, so no Content-Type or Content-Length either (as qBittorrent, and RFC 9110 for the length).
    res.end()
    return
  }
  res.setHeader('Content-Type', type)
  res.setHeader('Content-Length', typeof payload === 'string' ? Buffer.byteLength(payload) : payload.length)
  res.end(payload)
}
