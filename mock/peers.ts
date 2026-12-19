/**
 * Simulated swarms. Each torrent gets a fixed pool of peers (from its hash); a peer is connected while its own duty
 * cycle says so, which gives realistic churn without any stored randomness. Addresses come from the documentation
 * ranges (RFC 5737 / RFC 3849) and host names from example domains, so they never point at anyone real. About a third
 * of the public torrents also have one or two I2P peers (shown from Web API 2.13 while I2P is enabled).
 */
import type { MockTorrent, PeerLive, PoolPeer } from './model'
import { fnv1a, frac, mulberry32, pick, randInt, sha256hex, type Rng } from './random'
import { isComplete } from './torrent'

const CLIENTS: readonly [string, string, number][] = [
  // client, peer-id prefix, weight
  ['qBittorrent/5.0.2', '-qB5020-', 18],
  ['qBittorrent/4.6.7', '-qB4670-', 10],
  ['Transmission 4.0.6', '-TR4060-', 14],
  ['Deluge 2.1.1', '-DE211s-', 6],
  ['libtorrent (Rasterbar) 2.0.10', '-LT20A0-', 5],
  ['μTorrent 3.6.0', '-UT360S-', 7],
  ['BitComet 2.10', '-BC0210-', 4],
  ['Tixati 3.29', 'TIX0329-', 2],
  ['rTorrent 0.10.0', '-lt0E00-', 5],
  ['BiglyBT 3.7.0.0', '-BI3700-', 3],
  ['aria2/1.37.0', 'A2-1-37-0-', 2],
  ['KTorrent 24.8.3', '-KT5830-', 2],
  ['Free Download Manager 6.25', '-FD6250-', 2],
  ['Vuze 5.7.7.0', '-AZ5770-', 1],
  ['PicoTorrent 3.0.0', '-PI0300-', 1],
]

const COUNTRIES: readonly [string, string][] = [
  ['Germany', 'de'],
  ['United States', 'us'],
  ['Netherlands', 'nl'],
  ['France', 'fr'],
  ['Japan', 'jp'],
  ['Brazil', 'br'],
  ['Canada', 'ca'],
  ['United Kingdom', 'gb'],
  ['Sweden', 'se'],
  ['Poland', 'pl'],
  ['China', 'cn'],
  ['Australia', 'au'],
  ['South Korea', 'kr'],
  ['Spain', 'es'],
  ['Italy', 'it'],
  ['Finland', 'fi'],
  ['Switzerland', 'ch'],
  ['Taiwan', 'tw'],
  ['Czechia', 'cz'],
  ['India', 'in'],
  ['Norway', 'no'],
  ['Singapore', 'sg'],
]

const COMMON_PORTS = [6881, 6889, 51413, 50000, 49160, 8999, 42000]

function weightedClient(rnd: Rng): [string, string] {
  const total = CLIENTS.reduce((n, c) => n + c[2], 0)
  let r = rnd() * total
  for (const [client, id, w] of CLIENTS) {
    r -= w
    if (r < 0) return [client, id]
  }
  return [CLIENTS[0]![0], CLIENTS[0]![1]]
}

const hex4 = (rnd: Rng): string => randInt(rnd, 0, 0xffff).toString(16)

function address(rnd: Rng, lan: boolean): string {
  if (lan) return `192.168.1.${randInt(rnd, 2, 250)}`
  if (rnd() < 0.15) return `2001:db8:${hex4(rnd)}:${hex4(rnd)}::${hex4(rnd)}`
  return `${pick(rnd, ['192.0.2', '198.51.100', '203.0.113'])}.${randInt(rnd, 1, 254)}`
}

/** "ip:port", with IPv6 addresses in brackets, or an I2P peer's destination (the key sync/torrentPeers uses). */
export const peerKey = (p: Pick<PoolPeer, 'ip' | 'port' | 'i2p'>): string => p.i2p ?? (p.ip.includes(':') ? `[${p.ip}]:${p.port}` : `${p.ip}:${p.port}`)

const BASE32 = 'abcdefghijklmnopqrstuvwxyz234567'

/** An I2P destination as qBittorrent shows it: the base32 of a SHA-256, unpadded, lower case, + ".b32.i2p". */
export function i2pDestination(seed: string): string {
  const bytes = Buffer.from(sha256hex(seed), 'hex')
  let bits = ''
  for (const b of bytes) bits += b.toString(2).padStart(8, '0')
  let out = ''
  for (let i = 0; i < bits.length; i += 5) out += BASE32[parseInt(bits.slice(i, i + 5).padEnd(5, '0'), 2)]
  return `${out}.b32.i2p`
}

const I2P_CLIENTS: readonly [string, string][] = [
  ['qBittorrent/5.3.0', '-qB5300-'],
  ['BiglyBT 3.8.0.0', '-BI3800-'],
  ['libtorrent (Rasterbar) 2.0.11', '-LT20B0-'],
]

/** One or two I2P peers for about a third of the public torrents (none for the rest). */
function i2pPeers(t: MockTorrent): PoolPeer[] {
  if (t.private || t.swarm.pool === 0 || t.seed % 3 !== 0) return []
  const rnd = mulberry32(t.seed ^ 0x12b)
  const count = 1 + (t.seed % 2)
  return Array.from({ length: count }, (_, i) => {
    const [client, peerIdClient] = pick(rnd, I2P_CLIENTS)
    const seed = t.swarm.maxProgress >= 1 && rnd() < 0.5
    return {
      ip: '',
      port: 0,
      i2p: i2pDestination(`${t.hash}:i2p:${i}`),
      client,
      peerIdClient,
      country: '',
      countryCode: '',
      utp: false,
      incoming: rnd() < 0.5,
      encryption: 0,
      source: rnd() < 0.6 ? 'tracker' : 'pex',
      seed,
      p0: rnd(),
      rate: 0.0003 + rnd() * 0.002,
      period: 200 + rnd() * 600,
      phase: rnd(),
      // I2P tunnels are slow but steady.
      duty: 0.85,
      weight: 0.08 + rnd() * 0.1,
    } satisfies PoolPeer
  })
}

const HOST_PREFIXES = ['dsl', 'static', 'host', 'cpe', 'pool', 'customer'] as const
const HOST_DOMAINS = ['example.net', 'example.com', 'example.org'] as const
const LAN_HOSTS = ['nas', 'mediabox', 'raspberrypi', 'desktop'] as const

/**
 * What reverse DNS says about a peer (Web API 2.15.1+ host_name): LAN peers have their machine's name, about two in
 * three others a provider-style name, the rest none ('', as for addresses without a useful PTR record).
 */
export function peerHostName(p: Pick<PoolPeer, 'ip' | 'source' | 'i2p'>): string {
  if (p.i2p) return ''
  const h = fnv1a(p.ip)
  if (p.source === 'lsd' || p.ip.startsWith('192.168.')) return `${LAN_HOSTS[h % LAN_HOSTS.length]}.lan`
  if (h % 3 === 0) return ''
  const domain = HOST_DOMAINS[(h >>> 3) % HOST_DOMAINS.length]
  if (p.ip.includes(':')) return `ipv6-${p.ip.replace(/:+/g, '-')}.${domain}`
  return `${HOST_PREFIXES[(h >>> 6) % HOST_PREFIXES.length]}-${p.ip.replace(/\./g, '-')}.${domain}`
}

export function makePeer(rnd: Rng, opts: { seedChance: number; privateTorrent: boolean; source?: PoolPeer['source'] }): PoolPeer {
  const r = rnd()
  const source: PoolPeer['source'] =
    opts.source ?? (opts.privateTorrent ? 'tracker' : r < 0.5 ? 'tracker' : r < 0.75 ? 'dht' : r < 0.95 ? 'pex' : 'lsd')
  const [client, peerIdClient] = weightedClient(rnd)
  const [country, countryCode] = source === 'lsd' ? ['', ''] : pick(rnd, COUNTRIES)
  const seed = rnd() < opts.seedChance
  const enc = rnd()
  return {
    ip: address(rnd, source === 'lsd'),
    port: rnd() < 0.3 ? pick(rnd, COMMON_PORTS) : randInt(rnd, 10000, 65000),
    client,
    peerIdClient,
    country,
    countryCode,
    utp: rnd() < 0.45,
    incoming: rnd() < 0.35,
    encryption: enc < 0.55 ? 2 : enc < 0.8 ? 1 : 0,
    source,
    seed,
    p0: rnd(),
    rate: 0.0004 + rnd() * 0.004,
    period: 90 + rnd() * 800,
    phase: rnd(),
    duty: seed ? 0.55 + rnd() * 0.4 : 0.3 + rnd() * 0.6,
    weight: 0.15 + rnd() ** 2 * 0.85,
  }
}

/** The torrent's peer pool, made once from its hash. */
export function poolOf(t: MockTorrent): PoolPeer[] {
  if (t.pool) return t.pool
  const rnd = mulberry32(t.seed ^ 0x5eed)
  const swarm = t.swarm.seeds + t.swarm.leechers
  const seedChance = t.swarm.maxProgress < 1 ? 0 : swarm > 0 ? Math.min(0.85, Math.max(0.15, t.swarm.seeds / swarm)) : 0
  t.pool = Array.from({ length: t.swarm.pool }, () => makePeer(rnd, { seedChance, privateTorrent: t.private }))
  // Drawn with their own generator, so the other peers stay what they were.
  t.pool.push(...i2pPeers(t))
  return t.pool
}

/** A peer added by hand (torrents/addPeers): always connected, starts empty. */
export function manualPeer(ip: string, port: number): PoolPeer {
  const rnd = mulberry32(fnv1a(ip))
  const p = makePeer(rnd, { seedChance: 0, privateTorrent: false, source: 'manual' })
  return { ...p, ip, port, incoming: false, p0: 0, duty: 1, phase: 0 }
}

/** A leecher's progress at time `now` (it keeps downloading; when it wraps it is a new peer at that address). */
export function peerProgress(p: PoolPeer, now: number, maxProgress: number): number {
  if (p.seed) return 1
  const v = Math.min(0.999, frac(p.p0 + p.rate * now))
  return maxProgress < 1 ? v * maxProgress : v
}

const connectedAt = (p: PoolPeer, now: number): boolean => p.duty >= 1 || frac(now / p.period + p.phase) < p.duty

/**
 * Peers connected to a running torrent at `now`. Seeds drop seeds, so a finished torrent sees only leechers. `limit` is
 * the per-torrent connection limit; `banned` holds banned IPs; `off` the peer sources switched off (DHT, PeX, LSD);
 * I2P peers only connect while I2P is enabled.
 */
export function connectedPeers(
  t: MockTorrent,
  now: number,
  limit: number,
  banned: ReadonlySet<string>,
  off: ReadonlySet<string> = new Set(),
  i2p = false,
): PoolPeer[] {
  const complete = isComplete(t)
  const out: PoolPeer[] = []
  for (const p of [...t.extraPeers, ...poolOf(t)]) {
    if (out.length >= limit) break
    if (p.i2p ? !i2p : banned.has(p.ip)) continue
    if (off.has(p.source)) continue
    if (complete && (p.seed || peerProgress(p, now, t.swarm.maxProgress) >= 0.999)) continue
    if (connectedAt(p, now)) out.push(p)
  }
  return out
}

const FLAG_TEXT: Record<string, string> = {
  D: 'Interested (local) and unchoked (peer)',
  d: 'Interested (local) and choked (peer)',
  U: 'Interested (peer) and unchoked (local)',
  u: 'Interested (peer) and choked (local)',
  K: 'Not interested (local) and unchoked (peer)',
  '?': 'Not interested (peer) and unchoked (local)',
  O: 'Optimistic unchoke',
  S: 'Peer snubbed',
  I: 'Incoming connection',
  H: 'Peer from DHT',
  X: 'Peer from PEX',
  L: 'Peer from LSD',
  E: 'Encrypted traffic',
  e: 'Encrypted handshake',
  P: 'μTP',
}

/** qBittorrent's peer flags ("D I E P X") and their description lines. `mark` (stable per peer) picks the rare ones. */
export function peerFlags(p: PoolPeer, live: PeerLive | undefined, weComplete: boolean, mark: number): { flags: string; desc: string } {
  const f: string[] = []
  if ((live?.dlspeed ?? 0) > 0) f.push('D')
  else if (!weComplete) f.push(mark % 9 === 4 ? 'S' : 'd')
  if ((live?.upspeed ?? 0) > 0) {
    f.push('U')
    if (mark % 7 === 3) f.push('O')
  } else if (!p.seed) f.push('u')
  if (weComplete && f.length === 0) f.push('?')
  if (p.incoming) f.push('I')
  if (p.encryption === 2) f.push('E')
  else if (p.encryption === 1) f.push('e')
  if (p.utp) f.push('P')
  if (p.source === 'dht') f.push('H')
  else if (p.source === 'pex') f.push('X')
  else if (p.source === 'lsd') f.push('L')
  return { flags: f.join(' '), desc: f.map((c) => `${c} = ${FLAG_TEXT[c] ?? c}`).join('\n') }
}
