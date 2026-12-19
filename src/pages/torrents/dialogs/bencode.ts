/** Bencode decoder for .torrent files read in the browser (ported from openlist-web src/lib/bencode.ts). */
export type BValue = number | Uint8Array | BValue[] | { [key: string]: BValue }

export class BencodeError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'BencodeError'
  }
}

const MAX_DEPTH = 100
const dec = new TextDecoder()

class Reader {
  pos = 0
  constructor(private readonly b: Uint8Array) {}

  read(depth: number): BValue {
    if (depth > MAX_DEPTH) throw new BencodeError('nesting too deep')
    if (this.pos >= this.b.length) throw new BencodeError('unexpected end')
    const ch = this.b[this.pos]!
    if (ch === 0x69) return this.readInt() // 'i'
    if (ch === 0x6c) return this.readList(depth) // 'l'
    if (ch === 0x64) return this.readDict(depth) // 'd'
    if (ch >= 0x30 && ch <= 0x39) return this.readBytes() // '0'-'9'
    throw new BencodeError(`unexpected byte 0x${ch.toString(16)} at ${this.pos}`)
  }

  private readInt(): number {
    this.pos++ // skip 'i'
    const start = this.pos
    while (this.pos < this.b.length && this.b[this.pos] !== 0x65) this.pos++
    if (this.pos >= this.b.length) throw new BencodeError('unterminated integer')
    const raw = dec.decode(this.b.subarray(start, this.pos))
    this.pos++ // skip 'e'
    if (!/^(?:0|-?[1-9]\d*)$/.test(raw)) throw new BencodeError(`invalid integer: ${raw}`)
    const n = Number(raw)
    if (!Number.isSafeInteger(n)) throw new BencodeError(`integer out of range: ${raw}`)
    return n
  }

  private readBytes(): Uint8Array {
    const start = this.pos
    while (this.pos < this.b.length && this.b[this.pos] !== 0x3a) this.pos++
    if (this.pos >= this.b.length) throw new BencodeError('unterminated string length')
    const raw = dec.decode(this.b.subarray(start, this.pos))
    if (!/^(?:0|[1-9]\d*)$/.test(raw)) throw new BencodeError(`invalid string length: ${raw}`)
    const len = Number(raw)
    this.pos++ // skip ':'
    const end = this.pos + len
    if (!Number.isSafeInteger(end) || end > this.b.length) throw new BencodeError('string length out of bounds')
    const out = this.b.slice(this.pos, end)
    this.pos = end
    return out
  }

  private readList(depth: number): BValue[] {
    this.pos++ // skip 'l'
    const out: BValue[] = []
    while (this.pos < this.b.length && this.b[this.pos] !== 0x65) out.push(this.read(depth + 1))
    if (this.pos >= this.b.length) throw new BencodeError('unterminated list')
    this.pos++ // skip 'e'
    return out
  }

  private readDict(depth: number, onEntry?: (k: string, valStart: number, valEnd: number) => void): { [key: string]: BValue } {
    this.pos++ // skip 'd'
    const out: { [key: string]: BValue } = Object.create(null)
    while (this.pos < this.b.length && this.b[this.pos] !== 0x65) {
      const ch = this.b[this.pos]!
      if (ch < 0x30 || ch > 0x39) throw new BencodeError('dictionary key must be a byte string')
      const key = dec.decode(this.readBytes())
      const valStart = this.pos
      const val = this.read(depth + 1)
      const valEnd = this.pos
      out[key] = val
      onEntry?.(key, valStart, valEnd)
    }
    if (this.pos >= this.b.length) throw new BencodeError('unterminated dictionary')
    this.pos++ // skip 'e'
    return out
  }

  readTopDict(onEntry: (k: string, valStart: number, valEnd: number) => void): void {
    if (this.pos >= this.b.length || this.b[this.pos] !== 0x64) throw new BencodeError('top-level value is not a dictionary')
    this.readDict(0, onEntry)
    if (this.pos !== this.b.length) throw new BencodeError('trailing data')
  }
}

export function bdecode(bytes: Uint8Array): BValue {
  const r = new Reader(bytes)
  const v = r.read(0)
  if (r.pos !== bytes.length) throw new BencodeError('trailing data')
  return v
}

/** Raw bytes of a top-level dictionary entry (needed so torrent info-hash hashes original bytes, never re-encoded). */
export function rawValue(bytes: Uint8Array, key: string): Uint8Array | null {
  let found: Uint8Array | null = null
  const r = new Reader(bytes)
  r.readTopDict((k, start, end) => {
    if (k === key && found === null) found = bytes.slice(start, end)
  })
  return found
}
