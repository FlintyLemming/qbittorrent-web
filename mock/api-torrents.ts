/**
 * torrents/* readers: the list with qBittorrent's filters and sorting, details (properties, trackers, files, pieces,
 * web seeds), limits and the .torrent export.
 */
import { BRaw, bdecode, isDict } from './bencode'
import type { JsonObject } from './diff'
import { badRequest, bytes, conflict, json, text } from './http'
import type { MockTorrent } from './model'
import { reader, type Ctx, type Routes } from './route'
import { one, selected } from './select'
import { infoValue, torrentFile } from './torrent'
import { filesJson, pieceStatesJson, propertiesJson, torrentJson, trackersJson } from './views'

// ---- Listing ----

const ACTIVE = new Set(['metaDL', 'forcedMetaDL', 'downloading', 'forcedDL', 'uploading', 'forcedUP', 'moving'])

/** torrents/info `filter` with qBittorrent's meaning (both the 5.0 and the older names). */
export function matchesFilter(state: string, upspeed: number, filter: string): boolean {
  const s = state.replace(/^paused/, 'stopped')
  switch (filter) {
    case 'all':
      return true
    case 'downloading':
      return ['downloading', 'metaDL', 'forcedMetaDL', 'stalledDL', 'checkingDL', 'stoppedDL', 'queuedDL', 'forcedDL'].includes(s)
    case 'seeding':
      return ['uploading', 'stalledUP', 'checkingUP', 'queuedUP', 'forcedUP'].includes(s)
    case 'completed':
      return ['uploading', 'stalledUP', 'checkingUP', 'stoppedUP', 'queuedUP', 'forcedUP'].includes(s)
    case 'stopped':
    case 'paused':
      return s === 'stoppedDL' || s === 'stoppedUP'
    case 'running':
    case 'resumed':
      return s !== 'stoppedDL' && s !== 'stoppedUP'
    case 'active':
      return s === 'stalledDL' ? upspeed > 0 : ACTIVE.has(s)
    case 'inactive':
      return !matchesFilter(s, upspeed, 'active')
    case 'stalled':
      return s === 'stalledUP' || s === 'stalledDL'
    case 'stalled_uploading':
      return s === 'stalledUP'
    case 'stalled_downloading':
      return s === 'stalledDL'
    case 'checking':
      return s === 'checkingUP' || s === 'checkingDL' || s === 'checkingResumeData'
    case 'moving':
      return s === 'moving'
    case 'errored':
      return s === 'error' || s === 'missingFiles' || s === 'unknown'
    default:
      return true
  }
}

function compareValues(a: unknown, b: unknown): number {
  if (typeof a === 'number' && typeof b === 'number') return a - b
  if (typeof a === 'boolean' && typeof b === 'boolean') return Number(a) - Number(b)
  return String(a ?? '').localeCompare(String(b ?? ''), undefined, { numeric: true, sensitivity: 'base' })
}

function info(c: Ctx) {
  const w = c.w
  const filter = c.p.get('filter') ?? 'all'
  const category = c.p.get('category')
  const tag = c.p.get('tag')
  const priv = c.p.bool('private')
  const hashes = c.p.get('hashes') ? new Set(c.p.list('hashes', '|').map((h) => h.toLowerCase())) : null
  let list = [...w.torrents.values()]
    .filter((t) => !hashes || hashes.has(t.hash))
    .filter((t) => category === undefined || t.category === category)
    .filter((t) => tag === undefined || (tag === '' ? t.tags.size === 0 : t.tags.has(tag)))
    .filter((t) => priv === undefined || t.private === priv)
    .map((t): JsonObject => ({ hash: t.hash, ...torrentJson(w, t) }))
    .filter((j) => matchesFilter(String(j.state), Number(j.upspeed), filter))
  const sort = c.p.get('sort')
  if (sort) {
    // Checked against the first result only (an empty list takes any key), as qBittorrent does.
    if (list.length && !Object.hasOwn(list[0]!, sort)) throw badRequest("'sort' parameter is invalid")
    list.sort((a, b) => compareValues(a[sort], b[sort]))
    if (c.p.bool('reverse')) list.reverse()
  }
  // A negative offset counts from the end; one out of range starts from the beginning.
  let offset = c.p.num('offset') ?? 0
  if (offset < 0) offset += list.length
  if (offset < 0 || offset >= list.length) offset = 0
  const limit = c.p.num('limit') ?? 0
  list = list.slice(offset, limit > 0 ? offset + limit : undefined)
  return json(list)
}

/** The 20-byte piece hashes of a torrent, hex. */
function pieceHashes(t: MockTorrent): string[] {
  if (!t.hasMetadata) return []
  const v = infoValue(t)
  const info = v instanceof BRaw ? bdecode(v.bytes) : (v ?? undefined)
  const pieces = isDict(info) && info.pieces instanceof Uint8Array ? info.pieces : null
  if (!pieces) return []
  const out: string[] = []
  for (let i = 0; i + 20 <= pieces.length; i += 20) out.push(Buffer.from(pieces.subarray(i, i + 20)).toString('hex'))
  return out
}

export const torrentReadRoutes: Routes = {
  'torrents/info': reader(info),
  // Back-ported to 4.6.x.
  'torrents/count': reader((c) => text(String(c.w.torrents.size)), { since: '2.9.3' }),
  'torrents/properties': reader((c) => json(propertiesJson(c.w, one(c)))),
  'torrents/trackers': reader((c) => json(trackersJson(c.w, one(c)))),
  'torrents/webseeds': reader((c) => json(one(c).webSeeds.map((url) => ({ url })))),
  'torrents/files': reader((c) => {
    const t = one(c)
    const idx = c.p.get('indexes')
    const indexes = idx === undefined ? undefined : idx.split('|').map((s) => {
      const n = Number(s)
      if (!Number.isInteger(n) || n < 0) throw badRequest('Invalid file index')
      return n
    })
    return json(filesJson(c.w, t, indexes))
  }),
  'torrents/pieceStates': reader((c) => json(pieceStatesJson(one(c)))),
  'torrents/pieceHashes': reader((c) => json(pieceHashes(one(c)))),
  'torrents/downloadLimit': reader((c) => json(Object.fromEntries(selected(c).map((t) => [t.hash, t.dlLimit])))),
  'torrents/uploadLimit': reader((c) => json(Object.fromEntries(selected(c).map((t) => [t.hash, t.upLimit])))),
  'torrents/export': reader(
    (c) => {
      const t = one(c)
      if (!t.hasMetadata || !t.info) throw conflict(`Unable to export torrent file. Error: torrent "${t.name}" has no metadata`)
      // qBittorrent names the file after the hash; clients pick their own name.
      return bytes(torrentFile(t), 'application/x-bittorrent', { 'Content-Disposition': `attachment; filename="${t.hash}.torrent"` })
    },
    { since: '2.8.14' },
  ),
}
