/**
 * A small multipart/form-data parser (RFC 7578) for torrents/add, which browsers send as FormData: text fields and
 * .torrent files. Works on the whole body in memory; qBittorrent caps uploads anyway.
 */

export interface UploadedFile {
  field: string
  filename: string
  contentType: string
  data: Uint8Array
}

export interface MultipartBody {
  fields: [string, string][]
  files: UploadedFile[]
}

export class MultipartError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'MultipartError'
  }
}

const dec = new TextDecoder()
const enc = new TextEncoder()

/** The boundary from a Content-Type header ("multipart/form-data; boundary=----x"), or null. */
export function boundaryOf(contentType: string | undefined): string | null {
  if (!contentType || !/^multipart\/form-data/i.test(contentType)) return null
  const m = /boundary=(?:"([^"]+)"|([^;\s]+))/i.exec(contentType)
  return m ? (m[1] ?? m[2] ?? null) : null
}

function indexOf(hay: Uint8Array, needle: Uint8Array, from: number): number {
  const first = needle[0]
  outer: for (let i = hay.indexOf(first!, from); i !== -1 && i <= hay.length - needle.length; i = hay.indexOf(first!, i + 1)) {
    for (let j = 1; j < needle.length; j++) if (hay[i + j] !== needle[j]) continue outer
    return i
  }
  return -1
}

/**
 * Parameters of a Content-Disposition header: name, filename, and RFC 5987 filename* (UTF-8, percent-encoded).
 * Browsers send names raw (UTF-8, quotes as %22); curl escapes `"` and `\` with a backslash — only those two
 * escapes are undone, so a browser's "a\b.torrent" keeps its backslash.
 */
function dispositionParams(header: string): Record<string, string> {
  const out: Record<string, string> = {}
  const re = /;\s*([\w*-]+)\s*=\s*(?:"((?:[^"\\]|\\.)*)"|([^;]*))/g
  for (let m = re.exec(header); m; m = re.exec(header)) {
    const key = m[1]!.toLowerCase()
    const raw = m[2] !== undefined ? m[2].replace(/\\(["\\])/g, '$1') : (m[3] ?? '').trim()
    if (key === 'filename*') {
      const ext = /^([\w-]+)'[^']*'(.*)$/.exec(raw)
      try {
        out.filename = ext ? decodeURIComponent(ext[2]!) : raw
      } catch {
        out.filename = raw
      }
    } else if (!(key === 'filename' && out.filename !== undefined)) {
      out[key] = raw
    }
  }
  return out
}

const CR = 0x0d
const LF = 0x0a
const DASH = 0x2d

const startsAt = (hay: Uint8Array, needle: Uint8Array, at: number): boolean => {
  if (at + needle.length > hay.length) return false
  for (let i = 0; i < needle.length; i++) if (hay[at + i] !== needle[i]) return false
  return true
}

/**
 * Where the next real delimiter starts: CRLF "--boundary" followed by "--", or by optional spaces and CRLF. The same
 * bytes followed by anything else are part of the data.
 */
function nextDelimiter(body: Uint8Array, delim: Uint8Array, from: number): number {
  for (let i = indexOf(body, delim, from); i !== -1; i = indexOf(body, delim, i + 1)) {
    let j = i + delim.length
    if (body[j] === DASH && body[j + 1] === DASH) return i
    while (body[j] === 0x20 || body[j] === 0x09) j++
    if (body[j] === CR && body[j + 1] === LF) return i
  }
  return -1
}

/**
 * Splits a multipart/form-data body. Delimiters are "--boundary" at the very start or CRLF "--boundary" anywhere
 * else (so a file that merely contains the boundary text mid-line is not cut), followed by optional spaces and CRLF,
 * or "--" for the last one. A part's headers end at an empty line (a part may have none); file contents are kept
 * byte for byte.
 */
export function parseMultipart(body: Uint8Array, boundary: string): MultipartBody {
  const result: MultipartBody = { fields: [], files: [] }
  const dash = enc.encode('--' + boundary)
  const delim = enc.encode('\r\n--' + boundary)
  const eoh = enc.encode('\r\n\r\n')
  // `at` points at the "--boundary" of the delimiter being read.
  let at: number
  if (startsAt(body, dash, 0)) at = 0
  else {
    const first = indexOf(body, delim, 0)
    if (first === -1) throw new MultipartError('boundary not found')
    at = first + 2
  }
  for (;;) {
    at += dash.length
    // "--" after a delimiter closes the body.
    if (body[at] === DASH && body[at + 1] === DASH) break
    // Transport padding, then the line break.
    while (body[at] === 0x20 || body[at] === 0x09) at++
    if (body[at] !== CR || body[at + 1] !== LF) throw new MultipartError('malformed delimiter line')
    at += 2
    let headEnd: number
    let start: number
    if (body[at] === CR && body[at + 1] === LF) {
      headEnd = at
      start = at + 2
    } else {
      headEnd = indexOf(body, eoh, at)
      if (headEnd === -1) throw new MultipartError('unterminated part headers')
      start = headEnd + 4
    }
    const headers = new Map<string, string>()
    for (const line of dec.decode(body.subarray(at, headEnd)).split('\r\n')) {
      const i = line.indexOf(':')
      if (i > 0) headers.set(line.slice(0, i).trim().toLowerCase(), line.slice(i + 1).trim())
    }
    // The CRLF before the next delimiter belongs to the delimiter.
    const next = nextDelimiter(body, delim, start)
    if (next === -1) throw new MultipartError('unterminated part')
    const data = body.slice(start, next)
    const disp = dispositionParams(headers.get('content-disposition') ?? '')
    const name = disp.name ?? ''
    if (disp.filename !== undefined) {
      result.files.push({
        field: name,
        filename: disp.filename,
        contentType: headers.get('content-type') ?? 'application/octet-stream',
        data,
      })
    } else {
      result.fields.push([name, dec.decode(data)])
    }
    at = next + 2
  }
  return result
}
