/**
 * Pure helpers over a MockTorrent: sizes and progress, the state qBittorrent would report, how downloaded bytes spread
 * over files, piece maps, and the .torrent file it would export.
 */
import { BRaw, bencode, type BDict, type BValue } from './bencode'
import type { FilePriority, MockFile, MockTorrent } from './model'
import { fnv1a, mulberry32, seededBytes, sha1hex } from './random'

/** qBittorrent's "infinite" ETA (100 days). */
export const MAX_ETA = 8_640_000

const sum = (files: readonly MockFile[], f: (x: MockFile) => number): number => files.reduce((n, x) => n + f(x), 0)

export const totalSize = (t: MockTorrent): number => sum(t.files, (f) => f.size)
export const wantedSize = (t: MockTorrent): number => sum(t.files, (f) => (f.priority > 0 ? f.size : 0))
export const wantedDone = (t: MockTorrent): number => sum(t.files, (f) => (f.priority > 0 ? Math.min(f.done, f.size) : 0))
export const totalDone = (t: MockTorrent): number => sum(t.files, (f) => Math.min(f.done, f.size))

/** Every wanted byte is there (a torrent with nothing selected counts as finished, as in libtorrent). */
export const isComplete = (t: MockTorrent): boolean => t.hasMetadata && t.files.every((f) => f.priority === 0 || f.done >= f.size)

/** Fraction of the wanted data present; while checking, how far the check got. */
export function progressOf(t: MockTorrent, now: number): number {
  if (t.op?.kind === 'checking') return Math.min(1, Math.max(0, (now - t.op.start) / Math.max(1, t.op.until - t.op.start)))
  if (!t.hasMetadata) return 0
  const want = wantedSize(t)
  if (want === 0) return 0
  const p = wantedDone(t) / want
  // Never report 100% before the last byte is in.
  return isComplete(t) ? 1 : Math.min(0.999999, Math.floor(p * 1e6) / 1e6)
}

/**
 * The state name qBittorrent 5.0 reports (callers rename stopped* → paused* for 4.x), in TorrentImpl::updateState's
 * order: moving, missing files and errors win over stopped.
 */
export function stateOf(t: MockTorrent): string {
  if (t.op?.kind === 'moving') return 'moving'
  if (t.missing) return 'missingFiles'
  if (t.error) return 'error'
  const done = isComplete(t)
  if (t.op?.kind === 'checking') return done && !t.op.wipe ? 'checkingUP' : 'checkingDL'
  if (t.mode === 'stopped') return done ? 'stoppedUP' : 'stoppedDL'
  if (t.mode === 'forced') return !t.hasMetadata ? 'forcedMetaDL' : done ? 'forcedUP' : 'forcedDL'
  if (t.queued) return done ? 'queuedUP' : 'queuedDL'
  if (!t.hasMetadata) return 'metaDL'
  if (done) return t.upspeed > 0 ? 'uploading' : 'stalledUP'
  return t.dlspeed > 0 ? 'downloading' : 'stalledDL'
}

export const MAX_RATIO = 9999

/** Share ratio as qBittorrent computes it (uploaded over downloaded, or over the data size for added-complete data). */
export function ratioOf(t: MockTorrent): number {
  const done = wantedDone(t)
  const base = t.downloaded < done * 0.01 ? done : t.downloaded
  if (base <= 0) return t.uploaded > 0 ? MAX_RATIO : 0
  return Math.min(MAX_RATIO, t.uploaded / base)
}

/** Forgets what the trackers answered: qBittorrent resets their status when a torrent stops (or the session pauses). */
export function resetTrackers(t: MockTorrent): void {
  for (const tr of t.trackers) {
    tr.contacted = false
    tr.updatingUntil = 0
  }
}

/** Moving data right now (not stopped, queued, checking, moving or failed). */
export const isRunning = (t: MockTorrent): boolean =>
  t.mode !== 'stopped' && !t.queued && !t.op && !t.error && !t.missing

/** The folder all files sit in ("Sintel"), or '' for a single-file torrent. */
export function rootFolder(t: MockTorrent): string {
  const first = t.files[0]?.path ?? ''
  const i = first.indexOf('/')
  if (i <= 0) return ''
  const root = first.slice(0, i)
  return t.files.every((f) => f.path.startsWith(root + '/')) ? root : ''
}

export const joinPath = (base: string, rel: string): string => (rel ? base.replace(/\/+$/, '') + '/' + rel : base)

/**
 * Spreads `bytes` of fresh data over the wanted files: higher priorities first, then in file order for sequential
 * downloads or in proportion to what each file still needs. Returns the bytes used.
 */
export function distribute(t: MockTorrent, bytes: number): number {
  let left = bytes
  for (const prio of [7, 6, 1] as const) {
    if (left <= 0) break
    const group = t.files.filter((f) => f.priority === prio && f.done < f.size)
    if (t.seqDl) {
      for (const f of group) {
        const take = Math.min(left, f.size - f.done)
        f.done += take
        left -= take
        if (left <= 0) break
      }
    } else {
      for (let pass = 0; pass < 8 && left > 0.5; pass++) {
        const open = group.filter((f) => f.done < f.size)
        if (!open.length) break
        const need = sum(open, (f) => f.size - f.done)
        const share = Math.min(left, need)
        for (const f of open) {
          const take = Math.min(f.size - f.done, (share * (f.size - f.done)) / need)
          f.done += take
          left -= take
        }
      }
    }
    // Float dust must not keep a file at 99.9999…%.
    for (const f of group) if (f.size - f.done < 1) f.done = f.size
  }
  return bytes - Math.max(0, left)
}

/** Sets the wanted files to fraction `p` done (start-up data). */
export function setProgress(t: MockTorrent, p: number): void {
  const want = wantedSize(t)
  let left = p * want
  for (const f of t.files) {
    if (f.priority === 0) f.done = 0
    else if (t.seqDl) {
      f.done = Math.min(f.size, left)
      left -= f.done
    } else f.done = f.size * p
  }
}

/** Index ranges of pieces each file covers. */
export function fileRanges(t: MockTorrent): [number, number][] {
  let offset = 0
  return t.files.map((f) => {
    const first = Math.floor(offset / t.pieceLength)
    const last = Math.max(first, Math.floor((offset + Math.max(f.size, 1) - 1) / t.pieceLength))
    offset += f.size
    return [first, last]
  })
}

export const pieceCount = (t: MockTorrent): number => (t.hasMetadata ? Math.max(1, Math.ceil(totalSize(t) / t.pieceLength)) : 0)

/**
 * The order a file's pieces complete in: rarest-first looks random (a fixed stride through the file), sequential goes
 * in order; first/last piece priority fetches both ends first.
 */
export function pieceOrder(n: number, seq: boolean, firstLast: boolean, seed: number): Int32Array {
  const out = new Int32Array(n)
  if (n <= 0) return out
  let stride = 1
  let offset = 0
  if (!seq && n > 2) {
    stride = Math.max(1, Math.floor(n * 0.6180339887)) | 1
    while (gcd(stride, n) !== 1) stride++
    offset = seed % n
  }
  let k = 0
  if (firstLast && n > 2) {
    out[k++] = 0
    out[k++] = n - 1
  }
  for (let j = 0; k < n; j++) {
    const idx = (offset + j * stride) % n
    if (firstLast && n > 2 && (idx === 0 || idx === n - 1)) continue
    out[k++] = idx
  }
  return out
}

function gcd(a: number, b: number): number {
  while (b) [a, b] = [b, a % b]
  return a
}

/** 0 missing, 1 downloading, 2 have — for every piece. `inFlight`: pieces per file being fetched now. */
export function pieceStates(t: MockTorrent, inFlight: number): number[] {
  const n = pieceCount(t)
  const out = new Uint8Array(n)
  const ranges = fileRanges(t)
  t.files.forEach((f, i) => {
    const [first, last] = ranges[i]!
    const count = last - first + 1
    const have = f.done >= f.size ? count : Math.floor((f.done / Math.max(1, f.size)) * count)
    const order = pieceOrder(count, t.seqDl, t.firstLastPiecePrio, fnv1a(t.hash + f.path))
    for (let j = 0; j < have; j++) out[first + order[j]!] = 2
    if (inFlight > 0 && f.priority > 0 && have < count) {
      for (let j = have; j < Math.min(count, have + inFlight); j++) {
        const p = first + order[j]!
        if (out[p] === 0) out[p] = 1
      }
    }
  })
  return Array.from(out)
}

/** qBittorrent's automatic piece size: about 1500 pieces, 16 KiB – 16 MiB. */
export function autoPieceLength(size: number): number {
  let p = 16 * 1024
  while (p < 16 * 1024 * 1024 && size / p > 1500) p *= 2
  return p
}

export function magnetUri(t: MockTorrent): string {
  const parts = [`xt=urn:btih:${t.infohashV1 || t.hash}`]
  if (t.infohashV2) parts.push(`xt=urn:btmh:1220${t.infohashV2}`)
  parts.push(`dn=${encodeURIComponent(t.name)}`)
  for (const tr of t.trackers) parts.push(`tr=${encodeURIComponent(tr.url)}`)
  return 'magnet:?' + parts.join('&')
}

/** The `info` dictionary (or the uploaded raw bytes). */
export function infoValue(t: MockTorrent): BValue | null {
  const i = t.info
  if (!i) return null
  if (i.kind === 'raw') return new BRaw(i.bytes)
  const total = i.files ? i.files.reduce((n, f) => n + f.length, 0) : i.length
  const pieces = Math.max(1, Math.ceil(total / i.pieceLength))
  const d: BDict = { name: i.name, 'piece length': i.pieceLength, pieces: seededBytes(`${i.name}:${total}`, pieces * 20) }
  if (i.files) d.files = i.files.map((f) => ({ length: f.length, path: f.path }))
  else d.length = i.length
  if (i.private) d.private = 1
  return d
}

/** The v1 info-hash of a generated torrent: SHA-1 of its bencoded `info`, so exports check out in other clients. */
export function infoHashOf(t: MockTorrent): string {
  const v = infoValue(t)
  return v === null ? t.hash : sha1hex(bencode(v))
}

/** The .torrent file torrents/export answers with (current trackers and web seeds, original `info`). */
export function torrentFile(t: MockTorrent): Uint8Array {
  const info = infoValue(t)
  if (info === null) throw new Error('no metadata')
  const tiers = new Map<number, string[]>()
  for (const tr of t.trackers) tiers.set(tr.tier, [...(tiers.get(tr.tier) ?? []), tr.url])
  const root: BDict = {}
  const announceList = [...tiers.entries()].sort((a, b) => a[0] - b[0]).map(([, urls]) => urls)
  if (announceList.length) {
    root.announce = announceList[0]![0]!
    root['announce-list'] = announceList
  }
  if (t.comment) root.comment = t.comment
  root['created by'] = t.createdBy || 'qBittorrent v5.0.3'
  if (t.creationDate > 0) root['creation date'] = Math.floor(t.creationDate)
  root.info = info
  if (t.webSeeds.length) root['url-list'] = t.webSeeds
  return bencode(root)
}

/** Builds the generated `info` from the torrent's files (call before any rename). */
export function generatedInfo(t: MockTorrent): void {
  const root = rootFolder(t)
  if (root) {
    t.info = {
      kind: 'generated',
      name: root,
      pieceLength: t.pieceLength,
      files: t.files.map((f) => ({ path: f.path.split('/').slice(1), length: f.size })),
      length: 0,
      private: t.private,
    }
  } else {
    const f = t.files[0]
    t.info = { kind: 'generated', name: f?.path ?? t.name, pieceLength: t.pieceLength, files: null, length: f?.size ?? 0, private: t.private }
  }
}

const GiB = 1024 ** 3
const MiB = 1024 ** 2

/**
 * Plausible contents for a torrent known only by name (magnets, URLs): one file when the name looks like a file,
 * otherwise a folder shaped by what the name suggests (video, music, dataset).
 */
export function guessFiles(name: string, size?: number): MockFile[] {
  const rnd = mulberry32(fnv1a(name))
  const f = (path: string, bytes: number, priority: FilePriority = 1): MockFile => ({ path, size: Math.max(1, Math.round(bytes)), priority, done: 0 })
  const total = size && size > 0 ? size : Math.round((0.3 + rnd() * 3.7) * GiB)
  const safe = name.replace(/[\\/:*?"<>|]+/g, '_').trim() || 'torrent'
  if (/\.(iso|img|xz|zip|7z|gz|bz2|zst|pbf|zim|mkv|mp4|avi|webm|flac|mp3|epub|pdf|tar)$/i.test(safe)) return [f(safe, total)]
  if (/\b(1080p|720p|2160p|4k|film|movie|bluray|web-?dl|s\d\de\d\d)\b/i.test(safe)) {
    return [f(`${safe}/${safe}.mkv`, total - 2 * MiB), f(`${safe}/${safe}.en.srt`, 90 * 1024), f(`${safe}/poster.jpg`, 1.9 * MiB)]
  }
  if (/\b(flac|mp3|album|discography|ost|soundtrack)\b/i.test(safe)) {
    const n = 8 + Math.floor(rnd() * 8)
    const ext = /mp3/i.test(safe) ? 'mp3' : 'flac'
    const files = Array.from({ length: n }, (_, i) => f(`${safe}/${String(i + 1).padStart(2, '0')} Track ${i + 1}.${ext}`, (total - 3 * MiB) / n))
    return [...files, f(`${safe}/cover.jpg`, 3 * MiB)]
  }
  if (/\b(dataset|corpus|dump|archive|collection)\b/i.test(safe)) {
    return [f(`${safe}/data.tar.zst`, total - 64 * 1024), f(`${safe}/README.md`, 48 * 1024), f(`${safe}/LICENSE`, 16 * 1024)]
  }
  return [f(`${safe}/${safe}.bin`, total - 4096), f(`${safe}/README.txt`, 4096)]
}
