import type { Peer, PeersData } from '~/api/types'
import type { SortState } from '~/ui/DataTable'

/** The peers of one torrent as built up from sync/torrentPeers answers, keyed as the server keys them ("ip:port"). */
export interface PeerState {
  rid: number
  peers: Record<string, Peer>
  /** The server resolves countries (its "resolve peer countries" option). */
  showFlags: boolean
}

export const emptyPeers = (): PeerState => ({ rid: 0, peers: {}, showFlags: false })

const BLANK: Peer = {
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
  const peers: Record<string, Peer> = { ...base }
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
  'files',
]

const peerValue = (p: Peer, col: PeerCol): number | string => {
  switch (col) {
    case 'country': return p.country || p.country_code || ''
    case 'ip': return ipSortKey(p.ip)
    case 'port': return p.port
    case 'connection': return p.connection
    case 'flags': return p.flags
    case 'client': return p.client
    case 'progress': return p.progress
    case 'dl_speed': return p.dl_speed
    case 'up_speed': return p.up_speed
    case 'downloaded': return p.downloaded
    case 'uploaded': return p.uploaded
    case 'relevance': return p.relevance
    case 'files': return p.files
  }
}

/** Keys of `peers` in display order; ties (and an unknown column) fall back to the address. */
export function sortPeers(peers: Record<string, Peer>, sort: SortState | undefined): string[] {
  const col = sort && (PEER_COLS as readonly string[]).includes(sort.col) ? (sort.col as PeerCol) : 'ip'
  const dir = sort?.desc ? -1 : 1
  const byAddr = (a: string, b: string) => {
    const pa = peers[a]!
    const pb = peers[b]!
    return ipSortKey(pa.ip).localeCompare(ipSortKey(pb.ip)) || pa.port - pb.port || a.localeCompare(b)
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
