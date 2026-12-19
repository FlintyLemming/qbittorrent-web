/** Parameter helpers shared by the torrents/* endpoints: which torrents a request names, and qBittorrent's checks. */
import { isAbsolute, isReadOnly, normalizePath } from './fs'
import { badRequest, conflict, HttpError, notFound } from './http'
import type { MockTorrent } from './model'
import type { Ctx } from './route'

/** The torrents named by `hashes` ("h1|h2" or "all"); unknown hashes are skipped, as qBittorrent does. */
export function selected(c: Ctx, key = 'hashes'): MockTorrent[] {
  const raw = c.p.need(key)
  if (raw.trim().toLowerCase() === 'all') return [...c.w.torrents.values()]
  const out: MockTorrent[] = []
  for (const h of raw.split('|')) {
    const t = c.w.torrents.get(h.trim().toLowerCase())
    if (t && !out.includes(t)) out.push(t)
  }
  return out
}

/** The one torrent named by `hash` (404 when unknown). */
export function one(c: Ctx, key = 'hash'): MockTorrent {
  const t = c.w.torrents.get(c.p.need(key).trim().toLowerCase())
  if (!t) throw notFound()
  return t
}

export const nowSec = (c: Ctx): number => c.now / 1000

/** qBittorrent's category name rule: no backslashes, no empty path segments, no leading or trailing slash. */
export const validCategoryName = (name: string): boolean => name !== '' && !name.includes('\\') && !/(^\/)|(\/$)|(\/\/)/.test(name)

export const validTag = (tag: string): boolean => tag.trim() !== '' && !tag.includes(',')

/** A URL with a host and one of `schemes` (trackers: http(s), udp, ws(s); web seeds: http(s), ftp). */
export const isUrl = (s: string, schemes = /^(https?|udp|wss?):$/): boolean => {
  try {
    const u = new URL(s)
    return schemes.test(u.protocol) && !!u.hostname
  } catch {
    return false
  }
}

export const isWebSeed = (s: string): boolean => isUrl(s, /^(https?|ftp):$/)

export function needMetadata(t: MockTorrent): void {
  if (!t.hasMetadata) throw conflict("Torrent's metadata has not yet downloaded")
}

/**
 * A save path the mock can "create": absolute and not a system folder. qBittorrent's answers differ by endpoint:
 * setLocation ('move') only fails to make the folder (409); setSavePath / setDownloadPath ('set') also check that it
 * is writable — 403, which here does not mean the session ended.
 */
export function checkSavePath(path: string, how: 'move' | 'set'): string {
  const p = path.trim()
  if (!p) throw badRequest('Save path cannot be empty')
  if (!isAbsolute(p)) throw conflict(how === 'move' ? 'Cannot make save path' : 'Cannot create target directory')
  if (isReadOnly(p)) throw how === 'move' ? conflict('Cannot make save path') : new HttpError(403, 'Cannot write to directory')
  return normalizePath(p)
}

/** "ip:port" or "[v6]:port". */
export function parsePeer(s: string): { ip: string; port: number } | null {
  const m = /^\[([0-9a-f:.]+)\]:(\d{1,5})$/i.exec(s) ?? /^(\d{1,3}(?:\.\d{1,3}){3}):(\d{1,5})$/.exec(s)
  if (!m) return null
  const port = Number(m[2])
  return port > 0 && port < 65536 ? { ip: m[1]!.toLowerCase(), port } : null
}

/** Files inside the folder `folder` ("Root/sub"). */
export const inFolder = (t: MockTorrent, folder: string) => t.files.filter((f) => f.path.startsWith(folder + '/'))

/** A path inside a torrent: relative, no empty, "." or ".." segments. */
export const validRelPath = (p: string): boolean => p !== '' && !p.startsWith('/') && !p.endsWith('/') && !p.split('/').some((s) => s === '' || s === '.' || s === '..')
