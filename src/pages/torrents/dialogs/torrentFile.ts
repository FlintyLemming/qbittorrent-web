import { bdecode, BencodeError, rawValue, type BValue } from './bencode'
import { sha1, toHex } from './sha1'

/** What the add dialog shows of a .torrent file before it is sent: read in the browser, nothing leaves the page. */
export interface TorrentMeta {
  name: string
  /** Total size of the payload in bytes (BEP 47 padding files left out). */
  size: number
  files: number
  private: boolean
  /** v1 info-hash (hex) of v1 and hybrid torrents. */
  hashV1?: string
  /** v2 info-hash (hex, SHA-256) of v2 and hybrid torrents, when the browser can hash it (secure contexts only). */
  hashV2?: string
  /** qBittorrent's torrent ID (the key of sync/maindata): the v1 hash, else the v2 hash cut to 40 digits. */
  id?: string
}

type Dict = { [key: string]: BValue }

const dec = new TextDecoder()

const isDict = (v: BValue | undefined): v is Dict =>
  v !== undefined && typeof v === 'object' && !(v instanceof Uint8Array) && !Array.isArray(v)

const text = (v: BValue | undefined): string => (v instanceof Uint8Array ? dec.decode(v) : '')

/** BEP 47: a file whose `attr` holds "p" only pads pieces; clients neither show nor count it. */
const isPadding = (f: Dict): boolean => text(f.attr).includes('p')

/** Sums the files of a v1 info dictionary ("length" for one file, "files" for several). */
function v1Files(info: Dict): { size: number; files: number } | null {
  if (typeof info.length === 'number') return { size: Math.max(0, info.length), files: 1 }
  if (!Array.isArray(info.files)) return null
  let size = 0
  let files = 0
  for (const f of info.files) {
    if (!isDict(f) || typeof f.length !== 'number' || isPadding(f)) continue
    size += Math.max(0, f.length)
    files++
  }
  return { size, files }
}

/** Walks a v2 "file tree": a file is a node whose "" key holds its { length }. */
function v2Files(tree: Dict): { size: number; files: number } {
  let size = 0
  let files = 0
  const walk = (node: Dict, depth: number) => {
    if (depth > 64) return // a hostile file could nest without end; real trees are shallow
    for (const [key, child] of Object.entries(node)) {
      if (!isDict(child)) continue
      const leaf = key === '' ? child : null
      if (leaf) {
        if (typeof leaf.length === 'number') {
          size += Math.max(0, leaf.length)
          files++
        }
      } else walk(child, depth + 1)
    }
  }
  walk(tree, 0)
  return { size, files }
}

async function sha256Hex(bytes: Uint8Array): Promise<string | undefined> {
  const subtle = globalThis.crypto?.subtle
  if (!subtle) return undefined
  try {
    return toHex(new Uint8Array(await subtle.digest('SHA-256', bytes.slice())))
  } catch {
    return undefined
  }
}

/** Reads name, size, file count and info-hashes from the bytes of a .torrent file; throws BencodeError when it is not one. */
export async function parseTorrentFile(bytes: Uint8Array): Promise<TorrentMeta> {
  const root = bdecode(bytes)
  if (!isDict(root)) throw new BencodeError('torrent root is not a dictionary')
  const info = root.info
  if (!isDict(info)) throw new BencodeError('torrent info is not a dictionary')
  const infoRaw = rawValue(bytes, 'info')
  if (!infoRaw) throw new BencodeError('missing info dictionary')

  const isV2 = info['meta version'] === 2 && isDict(info['file tree'])
  const isV1 = info.pieces instanceof Uint8Array
  const counted = v1Files(info) ?? (isV2 ? v2Files(info['file tree'] as Dict) : null)
  if (!counted) throw new BencodeError('torrent lists no files')

  const name = text(info['name.utf-8']) || text(info.name)
  const hashV1 = isV1 ? toHex(await sha1(infoRaw)) : undefined
  const hashV2 = isV2 ? await sha256Hex(infoRaw) : undefined
  return {
    name,
    size: counted.size,
    files: counted.files,
    private: info.private === 1,
    hashV1,
    hashV2,
    id: hashV1 ?? hashV2?.slice(0, 40),
  }
}

export const isTorrentFile = (f: Pick<File, 'name' | 'type'>): boolean => /\.torrent$/i.test(f.name) || f.type === 'application/x-bittorrent'

export function readFileBytes(f: File): Promise<Uint8Array> {
  if (typeof f.arrayBuffer === 'function') return f.arrayBuffer().then((b) => new Uint8Array(b))
  return new Promise((resolve, reject) => {
    const r = new FileReader()
    r.onload = () => resolve(new Uint8Array(r.result as ArrayBuffer))
    r.onerror = () => reject(r.error)
    r.readAsArrayBuffer(f)
  })
}
