/**
 * The links the add dialog takes, one per line, as qBittorrent does: magnet URIs, http(s) URLs of .torrent files,
 * BitComet's bc://bt/ links and bare info-hashes (40 hex or 32 base32 digits for v1, 64 hex for v2).
 */

export type LinkKind = 'magnet' | 'http' | 'bc' | 'hash' | 'invalid'

export interface LinkInfo {
  line: string
  kind: LinkKind
  /** What to show: a magnet's dn, a URL's file name; undefined when nothing better than the line itself is known. */
  name?: string
  /** A magnet's exact length (xl), in bytes. */
  size?: number
  /** qBittorrent's torrent ID when the link names one (v1 hash, else the v2 hash cut to 40 digits), lower-case hex. */
  id?: string
}

/** The non-empty lines, trimmed, each once. */
export function splitLinks(text: string): string[] {
  const seen = new Set<string>()
  const out: string[] = []
  for (const raw of text.split(/\r?\n/)) {
    const s = raw.trim()
    if (s && !seen.has(s)) {
      seen.add(s)
      out.push(s)
    }
  }
  return out
}

const HEX40 = /^[0-9a-f]{40}$/i
const HEX64 = /^[0-9a-f]{64}$/i
const B32 = /^[a-z2-7]{32}$/i

/** RFC 4648 base32 (as old magnets carry info-hashes) → lower-case hex; null when it is not base32. */
export function base32ToHex(s: string): string | null {
  if (!/^[a-z2-7]+$/i.test(s)) return null
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'
  let bits = 0
  let value = 0
  let out = ''
  for (const ch of s.toUpperCase()) {
    value = (value << 5) | alphabet.indexOf(ch)
    bits += 5
    while (bits >= 8) {
      bits -= 8
      out += ((value >>> bits) & 0xff).toString(16).padStart(2, '0')
    }
  }
  return out
}

/** A btih value (hex or base32) → hex. */
function btihHex(v: string): string | undefined {
  if (HEX40.test(v)) return v.toLowerCase()
  if (B32.test(v)) return base32ToHex(v) ?? undefined
  return undefined
}

export interface Magnet {
  /** v1 info-hash, hex */
  v1?: string
  /** v2 info-hash (from btmh's SHA-256 multihash), hex */
  v2?: string
  name?: string
  size?: number
  trackers: string[]
}

/** Reads a magnet URI; null when it is not one. Unknown parameters are ignored. */
export function parseMagnet(uri: string): Magnet | null {
  const m = uri.trim().match(/^magnet:\?(.*)$/i)
  if (!m) return null
  const out: Magnet = { trackers: [] }
  let params: URLSearchParams
  try {
    params = new URLSearchParams(m[1]!)
  } catch {
    return null
  }
  for (const [key, value] of params) {
    const k = key.toLowerCase().replace(/\.\d+$/, '') // xt.1, tr.2 … number repeated parameters
    if (k === 'xt') {
      const v1 = value.match(/^urn:btih:(.+)$/i)
      const v2 = value.match(/^urn:btmh:1220([0-9a-f]{64})$/i)
      if (v1 && !out.v1) out.v1 = btihHex(v1[1]!)
      if (v2 && !out.v2) out.v2 = v2[1]!.toLowerCase()
    } else if (k === 'dn' && value.trim() && out.name === undefined) out.name = value.trim()
    else if (k === 'xl' && /^\d+$/.test(value)) out.size = Number(value)
    else if (k === 'tr' && value) out.trackers.push(value)
  }
  return out
}

export function linkKind(line: string): LinkKind {
  if (/^magnet:\?/i.test(line)) return 'magnet'
  if (/^https?:\/\/\S+$/i.test(line)) return 'http'
  if (/^bc:\/\/bt\//i.test(line)) return 'bc'
  if (HEX40.test(line) || HEX64.test(line) || B32.test(line)) return 'hash'
  return 'invalid'
}

/** The last path segment of a URL, decoded ("ubuntu.iso.torrent"); undefined when the URL has none. */
function urlFileName(url: string): string | undefined {
  try {
    const u = new URL(url)
    const last = u.pathname.split('/').filter(Boolean).pop()
    return last ? decodeURIComponent(last) : u.hostname || undefined
  } catch {
    return undefined
  }
}

export function linkInfo(line: string): LinkInfo {
  const kind = linkKind(line)
  switch (kind) {
    case 'magnet': {
      const m = parseMagnet(line)
      if (!m || (!m.v1 && !m.v2)) return { line, kind: 'invalid' }
      return { line, kind, name: m.name, size: m.size, id: m.v1 ?? m.v2?.slice(0, 40) }
    }
    case 'hash': {
      const id = HEX64.test(line) ? line.slice(0, 40).toLowerCase() : btihHex(line)
      return { line, kind, id }
    }
    case 'http':
      return { line, kind, name: urlFileName(line) }
    default:
      return { line, kind }
  }
}

/**
 * The links (and lone info-hashes) in free text, as from a drop or a paste: every whitespace-separated word that is one.
 * Links never hold raw white space (a magnet's is percent-encoded), so a sentence around them is simply left out.
 */
export function extractLinks(text: string): string[] {
  return splitLinks(text.split(/\s+/).join('\n')).filter((l) => linkKind(l) !== 'invalid')
}
