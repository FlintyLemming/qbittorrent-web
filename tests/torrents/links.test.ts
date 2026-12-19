import { describe, expect, it } from 'vitest'
import { dragMayAdd, extractLinks, isTorrentFile, torrentFiles } from '~/pages/torrents/links'

describe('extractLinks', () => {
  it('finds magnets, URLs, bc links and bare info-hashes, one per token', () => {
    const hash = '0123456789abcdef0123456789abcdef01234567'
    const text = `magnet:?xt=urn:btih:${hash}&dn=x\nhttps://example.org/a.torrent  bc://bt/abc ${hash.toUpperCase()}`
    expect(extractLinks(text)).toEqual([`magnet:?xt=urn:btih:${hash}&dn=x`, 'https://example.org/a.torrent', 'bc://bt/abc', hash.toUpperCase()])
  })

  it('drops other words, unwraps brackets and quotes, and removes duplicates', () => {
    expect(extractLinks('see <https://example.org/x.torrent>, and "magnet:?xt=urn:btih:abc" or https://example.org/x.torrent')).toEqual([
      'https://example.org/x.torrent',
      'magnet:?xt=urn:btih:abc',
    ])
    expect(extractLinks('just some words 12345')).toEqual([])
    expect(extractLinks('')).toEqual([])
  })
})

describe('torrent files', () => {
  it('knows a .torrent by extension or type', () => {
    expect(isTorrentFile({ name: 'a.TORRENT', type: '' })).toBe(true)
    expect(isTorrentFile({ name: 'download', type: 'application/x-bittorrent' })).toBe(true)
    expect(isTorrentFile({ name: 'a.txt', type: 'text/plain' })).toBe(false)
    expect(torrentFiles([{ name: 'a.torrent', type: '' }, { name: 'b.png', type: 'image/png' }])).toEqual([{ name: 'a.torrent', type: '' }])
    expect(torrentFiles(null)).toEqual([])
  })

  it('accepts drags of files and links only', () => {
    expect(dragMayAdd(['Files'])).toBe(true)
    expect(dragMayAdd(['text/uri-list', 'text/plain'])).toBe(true)
    expect(dragMayAdd(['text/plain'])).toBe(false)
    expect(dragMayAdd(undefined)).toBe(false)
  })
})
