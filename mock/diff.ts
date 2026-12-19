/**
 * rid-based sync like qBittorrent's SyncController: every answer is stored under a new response id; a request that
 * names a stored id gets only what changed since then, any other id (0, unknown, expired) a full update. Shapes follow
 * qBittorrent 4.6/5.0: changed torrents, categories and server_state carry only their changed fields, tags and
 * tracker entries come whole, removals in `*_removed` lists, and a section with nothing in it is left out — even from
 * a full update (an install without categories sends no `categories` key at all).
 */

export type Json = null | boolean | number | string | Json[] | { [key: string]: Json }
export type JsonObject = { [key: string]: Json }

/** One counter for every store, so an id from one stream (another torrent's peers) is never valid in another. */
export class RidCounter {
  private n = 0
  next(): number {
    this.n = (this.n % 1_000_000) + 1
    return this.n
  }
}

/** The last `keep` snapshots by response id. */
export class RidStore<T> {
  private readonly items = new Map<number, T>()
  constructor(
    private readonly counter: RidCounter,
    private readonly keep = 16,
  ) {}

  put(v: T): number {
    const rid = this.counter.next()
    this.items.set(rid, v)
    while (this.items.size > this.keep) {
      const oldest = this.items.keys().next().value
      if (oldest === undefined) break
      this.items.delete(oldest)
    }
    return rid
  }

  get(rid: number): T | undefined {
    return this.items.get(rid)
  }
}

export function sameJson(a: Json | undefined, b: Json | undefined): boolean {
  if (a === b) return true
  if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null) return false
  return JSON.stringify(a) === JSON.stringify(b)
}

/** The keys of `cur` whose values differ from `prev` (null when nothing changed). */
export function diffFields(prev: JsonObject, cur: JsonObject): JsonObject | null {
  let out: JsonObject | null = null
  for (const [k, v] of Object.entries(cur)) {
    if (!Object.hasOwn(prev, k) || !sameJson(prev[k], v)) (out ??= keyed<Json>())[k] = v
  }
  return out
}

/** An empty record without a prototype, so names like "__proto__" or "constructor" (a category, a tag) are plain keys. */
export const keyed = <T>(): Record<string, T> => Object.create(null) as Record<string, T>

/**
 * Changes between two keyed collections. `fields`: changed entries carry only their changed fields (torrents,
 * categories, peers); `whole`: a changed entry is sent whole.
 */
export function diffEntities(
  prev: Record<string, JsonObject>,
  cur: Record<string, JsonObject>,
  mode: 'fields' | 'whole',
): { changed: Record<string, JsonObject>; removed: string[] } {
  const changed = keyed<JsonObject>()
  for (const [key, v] of Object.entries(cur)) {
    const old = Object.hasOwn(prev, key) ? prev[key] : undefined
    if (!old) changed[key] = v
    else if (mode === 'fields') {
      const d = diffFields(old, v)
      if (d) changed[key] = d
    } else if (!sameJson(old, v)) changed[key] = v
  }
  const removed = Object.keys(prev).filter((k) => !Object.hasOwn(cur, k))
  return { changed, removed }
}

export interface MainSnapshot {
  torrents: Record<string, JsonObject>
  categories: Record<string, JsonObject>
  tags: string[]
  /** null where the emulated API has no tracker map (older than 4.6, see version.ts). */
  trackers: Record<string, string[]> | null
  server_state: JsonObject
}

const nonEmpty = (o: object): boolean => Object.keys(o).length > 0

/** The sync/maindata answer for `cur`, relative to `prev` when known. */
export function mainResponse(prev: MainSnapshot | undefined, cur: MainSnapshot, rid: number): JsonObject {
  if (!prev) {
    const full: JsonObject = { rid, full_update: true }
    if (nonEmpty(cur.torrents)) full.torrents = cur.torrents
    if (nonEmpty(cur.categories)) full.categories = cur.categories
    if (cur.tags.length) full.tags = cur.tags
    if (cur.trackers && nonEmpty(cur.trackers)) full.trackers = cur.trackers
    full.server_state = cur.server_state
    return full
  }
  const out: JsonObject = { rid }
  const t = diffEntities(prev.torrents, cur.torrents, 'fields')
  if (nonEmpty(t.changed)) out.torrents = t.changed
  if (t.removed.length) out.torrents_removed = t.removed
  const c = diffEntities(prev.categories, cur.categories, 'fields')
  if (nonEmpty(c.changed)) out.categories = c.changed
  if (c.removed.length) out.categories_removed = c.removed
  const had = new Set(prev.tags)
  const has = new Set(cur.tags)
  const tagsAdded = cur.tags.filter((x) => !had.has(x))
  const tagsRemoved = prev.tags.filter((x) => !has.has(x))
  if (tagsAdded.length) out.tags = tagsAdded
  if (tagsRemoved.length) out.tags_removed = tagsRemoved
  if (cur.trackers) {
    const before = prev.trackers ?? keyed<string[]>()
    const changed = keyed<string[]>()
    for (const [url, hashes] of Object.entries(cur.trackers)) if (!Object.hasOwn(before, url) || !sameJson(before[url], hashes)) changed[url] = hashes
    const removed = Object.keys(before).filter((u) => !Object.hasOwn(cur.trackers!, u))
    if (nonEmpty(changed)) out.trackers = changed
    if (removed.length) out.trackers_removed = removed
  }
  const s = diffFields(prev.server_state, cur.server_state)
  if (s) out.server_state = s
  return out
}

export interface PeersSnapshot {
  peers: Record<string, JsonObject>
  show_flags: boolean
}

/** The sync/torrentPeers answer for `cur`, relative to `prev` when known. */
export function peersResponse(prev: PeersSnapshot | undefined, cur: PeersSnapshot, rid: number): JsonObject {
  if (!prev) return { rid, full_update: true, peers: cur.peers, show_flags: cur.show_flags }
  const out: JsonObject = { rid }
  const d = diffEntities(prev.peers, cur.peers, 'fields')
  if (nonEmpty(d.changed)) out.peers = d.changed
  if (d.removed.length) out.peers_removed = d.removed
  if (prev.show_flags !== cur.show_flags) out.show_flags = cur.show_flags
  return out
}
