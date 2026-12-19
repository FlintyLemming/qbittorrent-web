// @vitest-environment node
import { createHash } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { BRaw, bdecode, bencode, bstr, decodeTorrent, isDict } from '../../mock/bencode'
import { boundaryOf, parseMultipart } from '../../mock/multipart'

const enc = new TextEncoder()
const dec = new TextDecoder()

describe('bencode', () => {
  it('encodes integers, strings, lists and dictionaries with sorted keys', () => {
    expect(dec.decode(bencode({ z: 1, a: ['x', -2], m: { b: 'é' } }))).toBe('d1:al1:xi-2ee1:md1:b2:ée1:zi1ee')
  })

  it('round-trips and keeps byte strings binary', () => {
    const bytes = new Uint8Array([0, 255, 10])
    const v = bdecode(bencode({ pieces: bytes, n: 42 }))
    expect(isDict(v)).toBe(true)
    if (!isDict(v)) return
    expect(v.n).toBe(42)
    expect(Array.from(v.pieces as Uint8Array)).toEqual([0, 255, 10])
  })

  it('rejects malformed input', () => {
    expect(() => bdecode(enc.encode('i01e'))).toThrow()
    expect(() => bdecode(enc.encode('5:ab'))).toThrow()
    expect(() => bdecode(enc.encode('d1:ai1e'))).toThrow()
    expect(() => bdecode(enc.encode('i1ei2e'))).toThrow()
  })

  it('finds the raw info bytes of a torrent and embeds raw values unchanged', () => {
    const info = bencode({ name: 'x.iso', 'piece length': 16384, length: 5, pieces: new Uint8Array(20) })
    const file = bencode({ announce: 'udp://t.example:1/announce', info: new BRaw(info) })
    const t = decodeTorrent(file)
    expect(Buffer.from(t.infoBytes).equals(Buffer.from(info))).toBe(true)
    expect(bstr(t.info.name)).toBe('x.iso')
    expect(createHash('sha1').update(t.infoBytes).digest('hex')).toHaveLength(40)
  })
})

describe('multipart', () => {
  it('reads the boundary from the content type', () => {
    expect(boundaryOf('multipart/form-data; boundary=----abc')).toBe('----abc')
    expect(boundaryOf('multipart/form-data; boundary="q r"')).toBe('q r')
    expect(boundaryOf('application/x-www-form-urlencoded')).toBeNull()
  })

  it('parses the fields and files a browser FormData sends', async () => {
    const form = new FormData()
    form.append('urls', 'magnet:?xt=urn:btih:0123\nhttps://example.org/a.torrent')
    form.append('category', 'Linux/Ubuntu')
    const payload = new Uint8Array([100, 0, 13, 10, 45, 45, 101])
    form.append('torrents', new Blob([payload]), 'Ubuntu 测试.torrent')
    const res = new Response(form)
    const boundary = boundaryOf(res.headers.get('content-type') ?? '')!
    const body = parseMultipart(new Uint8Array(await res.arrayBuffer()), boundary)
    // Browsers send text fields with CRLF line breaks.
    expect(body.fields).toEqual([
      ['urls', 'magnet:?xt=urn:btih:0123\r\nhttps://example.org/a.torrent'],
      ['category', 'Linux/Ubuntu'],
    ])
    expect(body.files).toHaveLength(1)
    expect(body.files[0]!.field).toBe('torrents')
    expect(body.files[0]!.filename).toBe('Ubuntu 测试.torrent')
    expect(Array.from(body.files[0]!.data)).toEqual(Array.from(payload))
  })

  it("decodes RFC 5987 filename* and keeps it over filename", () => {
    const b = 'XyZ'
    const raw =
      `--${b}\r\nContent-Disposition: form-data; name="torrents"; filename="fallback.torrent"; filename*=UTF-8''%E4%B8%AD.torrent\r\n` +
      `Content-Type: application/x-bittorrent\r\n\r\nDATA\r\n--${b}--\r\n`
    const body = parseMultipart(enc.encode(raw), b)
    expect(body.files[0]!.filename).toBe('中.torrent')
    expect(dec.decode(body.files[0]!.data)).toBe('DATA')
  })

  it('keeps binary file bytes that contain CRLF, dashes and the boundary text mid-line', () => {
    const b = '----WebKitFormBoundaryAbc123'
    // Not a delimiter: not preceded by CRLF, or not followed by CRLF or "--". Both are data.
    const payload = new Uint8Array([...enc.encode(`d4:x\r\n\r\nab--${b}\r\n--${b}xyz`), 0, 255, 13, 10, 45, 45, 0x65])
    const head = enc.encode(`--${b}\r\nContent-Disposition: form-data; name="torrents"; filename="a.torrent"\r\nContent-Type: application/x-bittorrent\r\n\r\n`)
    const tail = enc.encode(`\r\n--${b}\r\nContent-Disposition: form-data; name="paused"\r\n\r\ntrue\r\n--${b}--\r\n`)
    const body = parseMultipart(new Uint8Array([...head, ...payload, ...tail]), b)
    expect(Array.from(body.files[0]!.data)).toEqual(Array.from(payload))
    expect(body.fields).toEqual([['paused', 'true']])
  })

  it('reads raw UTF-8 names, curl-style escapes, a preamble, padding and empty values', () => {
    const b = 'xYz'
    const raw =
      `preamble to ignore\r\n--${b}  \r\nContent-Disposition: form-data; name="torrents"; filename="Fête \\"live\\" C:\\x.torrent"\r\n\r\nT\r\n` +
      `--${b}\r\ncontent-disposition: form-data; name="savepath"\r\n\r\n\r\n` +
      `--${b}\r\nContent-Disposition: form-data; name="tags"\r\n\r\n标签,x\r\n--${b}--`
    const body = parseMultipart(enc.encode(raw), b)
    // \" and \\ are curl's escapes; a lone backslash (as a browser sends it) stays.
    expect(body.files[0]!.filename).toBe('Fête "live" C:\\x.torrent')
    expect(body.fields).toEqual([
      ['savepath', ''],
      ['tags', '标签,x'],
    ])
  })

  it('rejects bodies that are not multipart', () => {
    expect(() => parseMultipart(enc.encode('no boundary here'), 'b')).toThrow()
    expect(() => parseMultipart(enc.encode('--b\r\nContent-Disposition: form-data; name="a"\r\n\r\nunterminated'), 'b')).toThrow()
    expect(() => parseMultipart(enc.encode('--bX\r\n\r\n'), 'b')).toThrow()
  })
})
