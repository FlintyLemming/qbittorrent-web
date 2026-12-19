// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { BencodeError, bdecode, rawValue } from '~/pages/torrents/dialogs/bencode'
import { sha1, sha1Sync, toHex } from '~/pages/torrents/dialogs/sha1'

const b = (s: string) => new TextEncoder().encode(s)

describe('bencode', () => {
  it('decodes ints, bytes, lists and dicts', () => {
    expect(bdecode(b('i42e'))).toBe(42)
    expect(bdecode(b('i-3e'))).toBe(-3)
    expect(bdecode(b('4:spam'))).toEqual(b('spam'))
    expect(bdecode(b('l4:spami1ee'))).toEqual([b('spam'), 1])
    expect(bdecode(b('d3:cow3:moo4:spaml1:a1:bee'))).toEqual({ cow: b('moo'), spam: [b('a'), b('b')] })
  })

  it('rejects malformed input and excessive nesting', () => {
    for (const bad of ['i42', '5:abc', 'x', 'i1ei2e', 'l', 'd3:cow', 'i-0e', 'i03e']) {
      expect(() => bdecode(b(bad)), bad).toThrow(BencodeError)
    }
    expect(() => bdecode(b('l'.repeat(200) + 'e'.repeat(200)))).toThrow(BencodeError)
  })

  it('extracts the raw bytes of a top-level dictionary value', () => {
    expect(rawValue(b('d4:infod1:ai1eee'), 'info')).toEqual(b('d1:ai1ee'))
    expect(rawValue(b('d1:xd4:infoi1eee'), 'info')).toBeNull()
    expect(rawValue(b('d1:xi1ee'), 'info')).toBeNull()
  })
})

describe('sha1', () => {
  const hex = async (s: string) => toHex(await sha1(b(s)))
  it('matches known vectors, and the pure-JS fallback agrees with WebCrypto', async () => {
    expect(await hex('abc')).toBe('a9993e364706816aba3e25717850c26c9cd0d89d')
    expect(await hex('')).toBe('da39a3ee5e6b4b0d3255bfef95601890afd80709')
    const big = new Uint8Array(200_003).map((_, i) => (i * 31) & 255)
    expect(toHex(sha1Sync(big))).toBe(toHex(await sha1(big)))
  })
})
