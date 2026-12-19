// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { BencodeError } from '~/pages/torrents/dialogs/bencode'
import { sha1Sync, toHex } from '~/pages/torrents/dialogs/sha1'
import { isTorrentFile, parseTorrentFile } from '~/pages/torrents/dialogs/torrentFile'

const B = (s: string) => new TextEncoder().encode(s)
const PIECES = '6:pieces20:' + 'a'.repeat(20)

describe('parseTorrentFile', () => {
  it('reads a single-file v1 torrent: name, size, one file, the info-hash as its ID', async () => {
    const info = `d6:lengthi12345e4:name9:hello.txt12:piece lengthi16384e${PIECES}e`
    const meta = await parseTorrentFile(B(`d8:announce5:http:4:info${info}e`))
    expect(meta).toMatchObject({ name: 'hello.txt', size: 12345, files: 1, private: false })
    expect(meta.hashV1).toBe(toHex(sha1Sync(B(info))))
    expect(meta.id).toBe(meta.hashV1)
    expect(meta.hashV2).toBeUndefined()
  })

  it('sums a multi-file torrent and leaves BEP 47 padding files out', async () => {
    const files =
      'l' +
      'd6:lengthi100e4:pathl5:a.txtee' +
      'd4:attr1:p6:lengthi28e4:pathl4:.pad2:28ee' +
      'd6:lengthi200e4:pathl3:sub5:b.txtee' +
      'e'
    const meta = await parseTorrentFile(B(`d4:infod5:files${files}4:name3:dir12:piece lengthi16384e${PIECES}7:privatei1eee`))
    expect(meta).toMatchObject({ name: 'dir', size: 300, files: 2, private: true })
  })

  it('prefers name.utf-8 and decodes UTF-8 names', async () => {
    const name = new TextEncoder().encode('电影')
    const info = `d6:lengthi1e4:name2:xx10:name.utf-8${name.length}:电影${PIECES}e`
    expect((await parseTorrentFile(B(`d4:info${info}e`))).name).toBe('电影')
  })

  it('reads a pure v2 file tree', async () => {
    const tree = 'd5:a.txtd0:d6:lengthi10eee3:subd5:b.txtd0:d6:lengthi20eeeee'
    const meta = await parseTorrentFile(B(`d4:infod9:file treed${tree.slice(1)}12:meta versioni2e4:name1:vee`))
    expect(meta).toMatchObject({ name: 'v', size: 30, files: 2 })
    expect(meta.hashV1).toBeUndefined()
    // Node has WebCrypto: the v2 hash is there, and the ID is its first 40 digits.
    expect(meta.hashV2).toMatch(/^[0-9a-f]{64}$/)
    expect(meta.id).toBe(meta.hashV2!.slice(0, 40))
  })

  it('rejects what is not a torrent', async () => {
    await expect(parseTorrentFile(B('not a torrent'))).rejects.toThrow()
    await expect(parseTorrentFile(B('d4:infoi1ee'))).rejects.toThrow(BencodeError)
    await expect(parseTorrentFile(B('d4:infod4:name1:xee'))).rejects.toThrow(BencodeError)
  })

  it('recognises .torrent files by name or type', () => {
    expect(isTorrentFile({ name: 'A.TORRENT', type: '' })).toBe(true)
    expect(isTorrentFile({ name: 'x', type: 'application/x-bittorrent' })).toBe(true)
    expect(isTorrentFile({ name: 'x.iso', type: '' })).toBe(false)
  })
})
