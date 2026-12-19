/**
 * log/main and log/peers: the start-up messages qBittorrent writes, events from the simulation, and background chatter
 * that keeps arriving (every level, so the log page's filters have something to filter).
 */
import { mulberry32, pick, randInt, type Rng } from './random'

/** 1 normal, 2 info, 4 warning, 8 critical. */
export type LogLevel = 1 | 2 | 4 | 8

export interface LogEntry {
  id: number
  message: string
  /** Seconds since the epoch (qBittorrent 4.5+; older versions sent milliseconds). */
  timestamp: number
  type: LogLevel
}

export interface PeerLogEntry {
  id: number
  ip: string
  /** Seconds since the epoch. */
  timestamp: number
  blocked: boolean
  reason: string
}

const MAX_ENTRIES = 20_000

export class LogStore<T extends { id: number }> {
  readonly items: T[] = []
  private nextId = 0

  add(make: (id: number) => T): T {
    const e = make(this.nextId++)
    this.items.push(e)
    if (this.items.length > MAX_ENTRIES) this.items.splice(0, this.items.length - MAX_ENTRIES)
    return e
  }

  /** Entries newer than `lastKnownId` (-1: everything kept). */
  since(lastKnownId: number): T[] {
    if (lastKnownId < 0) return [...this.items]
    // ids are increasing: find the first one after lastKnownId.
    let lo = 0
    let hi = this.items.length
    while (lo < hi) {
      const mid = (lo + hi) >> 1
      if (this.items[mid]!.id <= lastKnownId) lo = mid + 1
      else hi = mid
    }
    return this.items.slice(lo)
  }
}

type Ambient = [LogLevel, (rnd: Rng) => string]

const AMBIENT: Ambient[] = [
  [2, () => 'UPnP/NAT-PMP port mapping succeeded. Message: "successfully mapped port using UPnP. router: http://192.168.1.1:5000/rootDesc.xml external port: TCP/6881"'],
  [2, () => 'UPnP/NAT-PMP port mapping succeeded. Message: "successfully mapped port using UPnP. router: http://192.168.1.1:5000/rootDesc.xml external port: UDP/6881"'],
  [2, () => 'Detected external IP. IP: "203.0.113.42"'],
  [1, (r) => `Saving resume data for ${randInt(r, 3, 31)} torrents`],
  [4, () => 'Performance alert: upload rate limit is too low to keep up with the swarm ("upload_limit_too_low"). More info: https://libtorrent.org/reference-Alerts.html#enum-performance-warning-t'],
  [4, () => 'Performance alert: the send buffer watermark is too low ("send_buffer_watermark_too_low"). More info: https://libtorrent.org/reference-Alerts.html#enum-performance-warning-t'],
  [4, (r) => `Failed to connect to tracker. Tracker: "udp://tracker.coppersurfer.tk:6969". Reason: "Host not found (authoritative)". Attempts: ${randInt(r, 2, 40)}`],
  [2, (r) => `Reloaded IP filter. ${randInt(r, 0, 1) ? 'Parsed 0 rules.' : 'No rules.'}`],
  [8, () => 'UPnP/NAT-PMP port mapping failed. Message: "could not map port using NAT-PMP: no router found"'],
  [4, () => 'Couldn\'t download the IP geolocation database. Reason: "Host db-ip.com not found (Temporary failure in name resolution)"'],
  [2, () => 'Using built-in WebUI.'],
  [1, (r) => `DHT routing table refreshed. Nodes: ${randInt(r, 280, 520)}`],
]

/** Messages qBittorrent writes while starting. */
export function startupMessages(version: string, restored: readonly string[]): [LogLevel, string][] {
  const out: [LogLevel, string][] = [
    [1, `qBittorrent ${version} started. Process ID: 4242`],
    [2, 'Using config directory: /config/qBittorrent'],
    [2, 'Trying to listen on the following list of IP addresses: "0.0.0.0:6881,[::]:6881"'],
    [2, `Peer ID: "-qB${version.replace(/\D/g, '').padEnd(4, '0').slice(0, 4)}-"`],
    [2, `HTTP User-Agent: "qBittorrent/${version.replace(/^v/, '')}"`],
    [2, 'Distributed Hash Table (DHT) support: ON'],
    [2, 'Local Peer Discovery support: ON'],
    [2, 'Peer Exchange (PeX) support: ON'],
    [2, 'Anonymous mode: OFF'],
    [2, 'Encryption support: ON'],
    [2, 'IP geolocation database loaded. Type: DBIP-Country-Lite. Build time: Sun Dec 1 01:22:37 2024.'],
    [2, 'Successfully listening on IP. IP: "0.0.0.0". Port: "TCP/6881"'],
    [2, 'Successfully listening on IP. IP: "0.0.0.0". Port: "UTP/6881"'],
    [2, 'Successfully listening on IP. IP: "::". Port: "TCP/6881"'],
    [2, 'Successfully listening on IP. IP: "::". Port: "UTP/6881"'],
    [2, 'WebUI: Now listening on IP: *, port: 8080'],
  ]
  for (const name of restored) out.push([1, `Restored torrent. Torrent: "${name}"`])
  out.push([2, 'Detected external IP. IP: "203.0.113.42"'])
  out.push([4, 'Failed to load the IP filter. File: "". Reason: "File does not exist."'])
  return out
}

const REASONS = ['IP filter', 'port filter', 'privileged port', 'μTP is disabled', 'TCP is disabled', 'banned']

function peerIp(rnd: Rng): string {
  if (rnd() < 0.2) return `2001:db8:${randInt(rnd, 0, 0xffff).toString(16)}::${randInt(rnd, 1, 0xffff).toString(16)}`
  return `${pick(rnd, ['192.0.2', '198.51.100', '203.0.113'])}.${randInt(rnd, 1, 254)}`
}

/** Both logs plus the clock that keeps background messages coming. */
export class Logs {
  readonly main = new LogStore<LogEntry>()
  readonly peers = new LogStore<PeerLogEntry>()
  private readonly rnd: Rng
  private nextMain: number
  private nextPeer: number

  constructor(now: number) {
    this.rnd = mulberry32(0x10c)
    this.nextMain = now + 5_000
    this.nextPeer = now + 12_000
  }

  /** `atMs`: when it happened, in milliseconds (stored in seconds, as the API sends it). */
  add(type: LogLevel, message: string, atMs: number): void {
    this.main.add((id) => ({ id, message, timestamp: Math.floor(atMs / 1000), type }))
  }

  addPeer(ip: string, blocked: boolean, reason: string, atMs: number): void {
    this.peers.add((id) => ({ id, ip, timestamp: Math.floor(atMs / 1000), blocked, reason }))
  }

  /** Seeds the peer log with a history of blocked and banned addresses. */
  seedPeers(now: number, count: number): void {
    for (let i = count; i > 0; i--) this.ambientPeer(now - i * 47_000)
  }

  private ambientPeer(at: number): void {
    const reason = pick(this.rnd, REASONS)
    this.addPeer(peerIp(this.rnd), reason !== 'banned', reason === 'banned' ? '' : reason, at)
  }

  /** A background message (UPnP, external IP, performance alerts, tracker failures…). */
  ambient(): [LogLevel, string] {
    const [level, make] = pick(this.rnd, AMBIENT)
    return [level, make(this.rnd)]
  }

  /** Writes the background messages due by `now` (a long gap writes at most a few dozen). */
  catchUp(now: number): void {
    for (let n = 0; this.nextMain <= now && n < 40; n++) {
      const [level, message] = this.ambient()
      this.add(level, message, this.nextMain)
      this.nextMain += randInt(this.rnd, 6_000, 25_000)
    }
    if (this.nextMain <= now) this.nextMain = now + 5_000
    for (let n = 0; this.nextPeer <= now && n < 20; n++) {
      this.ambientPeer(this.nextPeer)
      this.nextPeer += randInt(this.rnd, 15_000, 45_000)
    }
    if (this.nextPeer <= now) this.nextPeer = now + 15_000
  }
}
