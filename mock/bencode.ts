/**
 * Bencoding for .torrent files: reading uploaded ones (torrents/add) and writing exported ones (torrents/export).
 * Byte strings decode to Uint8Array (piece hashes are binary); dictionary keys to strings.
 */

/** Already-encoded bytes to embed as they are (an uploaded torrent's `info`, so its hash stays the same). */
export class BRaw {
  constructor(readonly bytes: Uint8Array) {}
}

export type BValue = number | string | Uint8Array | BRaw | BValue[] | BDict
export interface BDict {
  [key: string]: BValue
}

export class BencodeError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'BencodeError'
  }
}

const enc = new TextEncoder()
const dec = new TextDecoder()

function concat(parts: Uint8Array[]): Uint8Array<ArrayBuffer> {
  let n = 0
  for (const p of parts) n += p.length
  const out = new Uint8Array(n)
  let at = 0
  for (const p of parts) {
    out.set(p, at)
    at += p.length
  }
  return out
}

function compareBytes(a: Uint8Array, b: Uint8Array): number {
  for (let i = 0; i < Math.min(a.length, b.length); i++) if (a[i] !== b[i]) return a[i]! - b[i]!
  return a.length - b.length
}

function encodeInto(v: BValue, out: Uint8Array[]): void {
  if (typeof v === 'number') {
    if (!Number.isSafeInteger(v)) throw new BencodeError(`not an integer: ${v}`)
    out.push(enc.encode(`i${v}e`))
  } else if (typeof v === 'string') {
    const b = enc.encode(v)
    out.push(enc.encode(`${b.length}:`), b)
  } else if (v instanceof Uint8Array) {
    out.push(enc.encode(`${v.length}:`), v)
  } else if (v instanceof BRaw) {
    out.push(v.bytes)
  } else if (Array.isArray(v)) {
    out.push(enc.encode('l'))
    for (const item of v) encodeInto(item, out)
    out.push(enc.encode('e'))
  } else {
    // Keys sorted as raw byte strings, as the format requires.
    const keys = Object.keys(v)
      .map((k) => ({ k, b: enc.encode(k) }))
      .sort((x, y) => compareBytes(x.b, y.b))
    out.push(enc.encode('d'))
    for (const { k, b } of keys) {
      out.push(enc.encode(`${b.length}:`), b)
      encodeInto(v[k]!, out)
    }
    out.push(enc.encode('e'))
  }
}

export function bencode(v: BValue): Uint8Array<ArrayBuffer> {
  const parts: Uint8Array[] = []
  encodeInto(v, parts)
  return concat(parts)
}

const MAX_DEPTH = 100

class Reader {
  pos = 0
  /** Byte range of the top-level dictionary's `info` value. */
  info: [number, number] | null = null
  constructor(private readonly b: Uint8Array) {}

  read(depth: number): BValue {
    if (depth > MAX_DEPTH) throw new BencodeError('nesting too deep')
    const ch = this.b[this.pos]
    if (ch === undefined) throw new BencodeError('unexpected end')
    if (ch === 0x69) return this.readInt()
    if (ch === 0x6c) return this.readList(depth)
    if (ch === 0x64) return this.readDict(depth)
    if (ch >= 0x30 && ch <= 0x39) return this.readBytes()
    throw new BencodeError(`unexpected byte 0x${ch.toString(16)} at ${this.pos}`)
  }

  private until(byte: number, what: string): string {
    const start = this.pos
    while (this.pos < this.b.length && this.b[this.pos] !== byte) this.pos++
    if (this.pos >= this.b.length) throw new BencodeError(`unterminated ${what}`)
    const raw = dec.decode(this.b.subarray(start, this.pos))
    this.pos++
    return raw
  }

  private readInt(): number {
    this.pos++
    const raw = this.until(0x65, 'integer')
    if (!/^(?:0|-?[1-9]\d*)$/.test(raw)) throw new BencodeError(`invalid integer: ${raw}`)
    const n = Number(raw)
    if (!Number.isSafeInteger(n)) throw new BencodeError(`integer out of range: ${raw}`)
    return n
  }

  private readBytes(): Uint8Array {
    const raw = this.until(0x3a, 'string length')
    if (!/^(?:0|[1-9]\d*)$/.test(raw)) throw new BencodeError(`invalid string length: ${raw}`)
    const end = this.pos + Number(raw)
    if (end > this.b.length) throw new BencodeError('string length out of bounds')
    const out = this.b.slice(this.pos, end)
    this.pos = end
    return out
  }

  private readList(depth: number): BValue[] {
    this.pos++
    const out: BValue[] = []
    while (this.pos < this.b.length && this.b[this.pos] !== 0x65) out.push(this.read(depth + 1))
    if (this.pos >= this.b.length) throw new BencodeError('unterminated list')
    this.pos++
    return out
  }

  private readDict(depth: number): BDict {
    this.pos++
    const out: BDict = Object.create(null) as BDict
    while (this.pos < this.b.length && this.b[this.pos] !== 0x65) {
      const ch = this.b[this.pos]!
      if (ch < 0x30 || ch > 0x39) throw new BencodeError('dictionary key must be a byte string')
      const key = dec.decode(this.readBytes())
      const start = this.pos
      out[key] = this.read(depth + 1)
      if (depth === 0 && key === 'info') this.info = [start, this.pos]
    }
    if (this.pos >= this.b.length) throw new BencodeError('unterminated dictionary')
    this.pos++
    return out
  }
}

export function bdecode(bytes: Uint8Array): BValue {
  const r = new Reader(bytes)
  const v = r.read(0)
  if (r.pos !== bytes.length) throw new BencodeError('trailing data')
  return v
}

/** Decodes a .torrent: its root dictionary and the raw bytes of `info` (what the info-hash is computed over). */
export function decodeTorrent(bytes: Uint8Array): { root: BDict; info: BDict; infoBytes: Uint8Array } {
  const r = new Reader(bytes)
  const root = r.read(0)
  if (r.pos !== bytes.length) throw new BencodeError('trailing data')
  if (!isDict(root)) throw new BencodeError('top-level value is not a dictionary')
  const info = root.info
  if (!r.info || !isDict(info)) throw new BencodeError('missing info dictionary')
  return { root, info, infoBytes: bytes.slice(r.info[0], r.info[1]) }
}

export const isDict = (v: BValue | undefined): v is BDict =>
  typeof v === 'object' && v !== null && !(v instanceof Uint8Array) && !(v instanceof BRaw) && !Array.isArray(v)

/** A byte string (or string) as UTF-8 text; '' for anything else. */
export function bstr(v: BValue | undefined): string {
  if (typeof v === 'string') return v
  if (v instanceof Uint8Array) return dec.decode(v)
  return ''
}

export const bint = (v: BValue | undefined): number | undefined => (typeof v === 'number' ? v : undefined)

export const blist = (v: BValue | undefined): BValue[] => (Array.isArray(v) ? v : [])
