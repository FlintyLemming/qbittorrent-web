import { describe, expect, it } from 'vitest'
import { base32ToHex, extractLinks, linkInfo, linkKind, parseMagnet, splitLinks } from '~/pages/torrents/dialogs/links'

const HASH = 'c9e15763f722f23e98a29decdfae341b98d53056'

describe('links', () => {
  it('splits lines, trimmed, each once', () => {
    expect(splitLinks(' a \r\n\n b\na\n')).toEqual(['a', 'b'])
  })

  it('tells the kinds qBittorrent accepts', () => {
    expect(linkKind(`magnet:?xt=urn:btih:${HASH}`)).toBe('magnet')
    expect(linkKind('https://x.org/a.torrent')).toBe('http')
    expect(linkKind('bc://bt/abc')).toBe('bc')
    expect(linkKind(HASH)).toBe('hash')
    expect(linkKind('a'.repeat(64))).toBe('hash')
    expect(linkKind('ZXCVBNMASDFGHJKLQWERTYUIOP234567')).toBe('hash')
    expect(linkKind('ftp://x')).toBe('invalid')
    expect(linkKind('hello world')).toBe('invalid')
  })

  it('converts base32 info-hashes to hex', () => {
    // base32 of the 20 bytes 0x00..0x13
    const bytes = Array.from({ length: 20 }, (_, i) => i)
    const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'
    let bits = ''
    for (const x of bytes) bits += x.toString(2).padStart(8, '0')
    const b32 = bits.match(/.{5}/g)!.map((c) => alphabet[parseInt(c, 2)]).join('')
    expect(base32ToHex(b32)).toBe(bytes.map((x) => x.toString(16).padStart(2, '0')).join(''))
    expect(base32ToHex('not base32!')).toBeNull()
  })

  it('reads a magnet: hash, display name, size and trackers', () => {
    const m = parseMagnet(`magnet:?xt=urn:btih:${HASH.toUpperCase()}&dn=Big+Buck%20Bunny&xl=276445467&tr=udp%3A%2F%2Ft.example%3A1337&tr.1=http://b`)
    expect(m).toEqual({ v1: HASH, name: 'Big Buck Bunny', size: 276445467, trackers: ['udp://t.example:1337', 'http://b'] })
    const v2 = parseMagnet(`magnet:?xt=urn:btmh:1220${'ab'.repeat(32)}`)
    expect(v2?.v2).toBe('ab'.repeat(32))
    expect(parseMagnet('https://x')).toBeNull()
  })

  it('describes each line for the dialog', () => {
    expect(linkInfo(`magnet:?xt=urn:btih:${HASH}&dn=x`)).toEqual({ line: `magnet:?xt=urn:btih:${HASH}&dn=x`, kind: 'magnet', name: 'x', size: undefined, id: HASH })
    expect(linkInfo(`magnet:?xt=urn:btmh:1220${'cd'.repeat(32)}`).id).toBe('cd'.repeat(20))
    expect(linkInfo('magnet:?dn=nohash').kind).toBe('invalid')
    expect(linkInfo('https://x.org/files/My%20Show.torrent?k=1')).toMatchObject({ kind: 'http', name: 'My Show.torrent' })
    expect(linkInfo(HASH.toUpperCase())).toMatchObject({ kind: 'hash', id: HASH })
    expect(linkInfo('e'.repeat(64)).id).toBe('e'.repeat(40))
  })

  it('finds the links in dropped or pasted text', () => {
    expect(extractLinks(`see https://a.org/x.torrent and\nmagnet:?xt=urn:btih:${HASH} ok`)).toEqual(['https://a.org/x.torrent', `magnet:?xt=urn:btih:${HASH}`])
  })
})
