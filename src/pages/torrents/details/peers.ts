import type { Peer, PeersData } from '~/api/types'
import type { SortState } from '~/ui/DataTable'

/** A peer as sync/torrentPeers sends it; Web API 2.16 added `contribution` (0–1, the share of its progress we sent). */
export type PeerRow = Peer & { contribution?: number }

/**
 * The peers of one torrent as built up from sync/torrentPeers answers, keyed as the server keys them: "ip:port", or an
 * I2P peer's destination ("….b32.i2p", Web API 2.13+), which has no IP, port or country.
 */
export interface PeerState {
  rid: number
  peers: Record<string, PeerRow>
  /** The server resolves countries (its "resolve peer countries" option). */
  showFlags: boolean
}

export const emptyPeers = (): PeerState => ({ rid: 0, peers: {}, showFlags: false })

const BLANK: PeerRow = {
  client: '',
  connection: '',
  dl_speed: 0,
  downloaded: 0,
  files: '',
  flags: '',
  flags_desc: '',
  ip: '',
  port: 0,
  progress: 0,
  relevance: 0,
  up_speed: 0,
  uploaded: 0,
}

/**
 * The state after one answer, which holds everything (`full_update`) or only the fields that changed since `rid`.
 * Returns a new state; peers that did not change keep their objects, so a keyed store reconciles cheaply.
 */
export function mergePeers(s: PeerState, d: PeersData): PeerState {
  const base = d.full_update ? {} : s.peers
  const peers: Record<string, PeerRow> = { ...base }
  for (const [key, patch] of Object.entries(d.peers ?? {})) {
    const cur = base[key]
    peers[key] = cur ? { ...cur, ...patch } : { ...BLANK, ...patch }
  }
  for (const key of d.peers_removed ?? []) delete peers[key]
  return { rid: d.rid, peers, showFlags: d.show_flags ?? s.showFlags }
}

/** "CN" → 🇨🇳 (two regional indicator letters); '' for anything that is not a two-letter code. */
export function flagEmoji(code: string | undefined): string {
  if (!code || !/^[a-z]{2}$/i.test(code)) return ''
  return String.fromCodePoint(...[...code.toUpperCase()].map((c) => 0x1f1e6 + c.charCodeAt(0) - 65))
}

/** "1.2.3.4:6881", "[2001:db8::1]:6881": what transfer/banPeers and the clipboard take. */
export const peerAddress = (ip: string, port: number): string => (ip.includes(':') ? `[${ip}]:${port}` : `${ip}:${port}`)

/** An I2P peer (Web API 2.13+): reached through its destination, with no IP address (so it cannot be banned). */
export const isI2P = (p: Pick<Peer, 'i2p_dest'> | undefined): boolean => !!p?.i2p_dest

/** What copying a peer gives: "ip:port", an I2P peer's destination, else the server's key for it. */
export function peerText(p: Pick<Peer, 'ip' | 'port' | 'i2p_dest'> | undefined, key: string): string {
  if (p?.i2p_dest) return p.i2p_dest
  return p?.ip ? peerAddress(p.ip, p.port) : key
}

/**
 * An I2P destination short enough for a cell: "ukeu3k5o…dnkdq.b32.i2p" (the full one goes in the tooltip); short ones
 * are left as they are.
 */
export function shortI2P(dest: string): string {
  const m = /^(.+)(\.b32\.i2p)$/i.exec(dest)
  const [body, tail] = m ? [m[1]!, m[2]!] : [dest, '']
  if (body.length <= 16) return dest
  return `${body.slice(0, 8)}…${body.slice(-5)}${tail}`
}

const isIPv4 = (s: string): boolean => {
  const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(s)
  return !!m && m.slice(1).every((x) => Number(x) <= 255)
}

const isIPv6 = (s: string): boolean => {
  if (!s.includes(':') || !/^[0-9a-f:.]+$/i.test(s)) return false
  try {
    return new URL(`http://[${s}]/`).hostname.length > 2
  } catch {
    return false
  }
}

const validPort = (p: string): boolean => /^\d{1,5}$/.test(p) && Number(p) >= 1 && Number(p) <= 65535

/** One "ip:port" as typed ("1.2.3.4:6881", "[::1]:6881"), normalised; null when it is not one. */
export function parsePeer(input: string): string | null {
  const s = input.trim()
  const v6 = /^\[([^\]]+)\]:(\d+)$/.exec(s)
  if (v6) return isIPv6(v6[1]!) && validPort(v6[2]!) ? `[${v6[1]!.toLowerCase()}]:${Number(v6[2])}` : null
  const v4 = /^([^:]+):(\d+)$/.exec(s)
  if (v4) return isIPv4(v4[1]!) && validPort(v4[2]!) ? `${v4[1]}:${Number(v4[2])}` : null
  return null
}

/** Peers typed one per line (or separated by spaces / commas): the valid ones, deduplicated, and the rest. */
export function parsePeerList(text: string): { peers: string[]; bad: string[] } {
  const peers: string[] = []
  const bad: string[] = []
  for (const part of text.split(/[\s,;]+/)) {
    if (!part) continue
    const p = parsePeer(part)
    if (p === null) bad.push(part)
    else if (!peers.includes(p)) peers.push(p)
  }
  return { peers, bad }
}

/**
 * What torrents/addPeers did for `hash`: it answers {"<hash>": {"added": n, "failed": m}} (qBittorrent 4.4+). Null when
 * the answer is not that (an older server's empty body), so the caller can only count what it sent.
 */
export function addPeersResult(text: string, hash: string): { added: number; failed: number } | null {
  let v: unknown
  try {
    v = JSON.parse(text)
  } catch {
    return null
  }
  if (!v || typeof v !== 'object') return null
  const r = (v as Record<string, unknown>)[hash] ?? (v as Record<string, unknown>)[hash.toLowerCase()]
  if (!r || typeof r !== 'object') return null
  const { added, failed } = r as { added?: unknown; failed?: unknown }
  if (typeof added !== 'number' || !Number.isFinite(added)) return null
  return { added, failed: typeof failed === 'number' && Number.isFinite(failed) ? failed : 0 }
}

/** IPv4 before IPv6, each in numeric order. */
export function ipSortKey(ip: string): string {
  if (isIPv4(ip)) return '4:' + ip.split('.').map((x) => x.padStart(3, '0')).join('.')
  return '6:' + ip.toLowerCase()
}

/** How a peer sorts by address: IPv4, then IPv6, then I2P destinations. */
const addrKey = (p: PeerRow): string => (p.i2p_dest ? 'i:' + p.i2p_dest.toLowerCase() : ipSortKey(p.ip))

export type PeerCol =
  | 'country'
  | 'ip'
  | 'port'
  | 'connection'
  | 'flags'
  | 'client'
  | 'progress'
  | 'dl_speed'
  | 'up_speed'
  | 'downloaded'
  | 'uploaded'
  | 'relevance'
  | 'contribution'
  | 'files'

export const PEER_COLS: readonly PeerCol[] = [
  'country',
  'ip',
  'port',
  'connection',
  'flags',
  'client',
  'progress',
  'dl_speed',
  'up_speed',
  'downloaded',
  'uploaded',
  'relevance',
  'contribution',
  'files',
]

const peerValue = (p: PeerRow, col: PeerCol): number | string => {
  switch (col) {
    case 'country': return p.country || p.country_code || ''
    case 'ip': return addrKey(p)
    case 'port': return p.i2p_dest ? -1 : p.port
    case 'connection': return p.connection
    case 'flags': return p.flags
    case 'client': return p.client
    case 'progress': return p.progress
    case 'dl_speed': return p.dl_speed
    case 'up_speed': return p.up_speed
    case 'downloaded': return p.downloaded
    case 'uploaded': return p.uploaded
    case 'relevance': return p.relevance
    case 'contribution': return p.contribution ?? -1
    case 'files': return p.files
  }
}

/** Keys of `peers` in display order; ties (and an unknown column) fall back to the address. */
export function sortPeers(peers: Record<string, PeerRow>, sort: SortState | undefined): string[] {
  const col = sort && (PEER_COLS as readonly string[]).includes(sort.col) ? (sort.col as PeerCol) : 'ip'
  const dir = sort?.desc ? -1 : 1
  const byAddr = (a: string, b: string) => {
    const pa = peers[a]!
    const pb = peers[b]!
    return addrKey(pa).localeCompare(addrKey(pb)) || (pa.port ?? 0) - (pb.port ?? 0) || a.localeCompare(b)
  }
  return Object.keys(peers).sort((a, b) => {
    const va = peerValue(peers[a]!, col)
    const vb = peerValue(peers[b]!, col)
    const c =
      typeof va === 'number' && typeof vb === 'number'
        ? va - vb
        : String(va).localeCompare(String(vb), undefined, { numeric: true, sensitivity: 'base' })
    return c * dir || byAddr(a, b)
  })
}
