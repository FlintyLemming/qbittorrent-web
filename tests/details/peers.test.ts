import { describe, expect, it } from 'vitest'
import type { Peer } from '~/api/types'
import {
  addPeersResult,
  emptyPeers,
  flagEmoji,
  ipSortKey,
  mergePeers,
  parsePeer,
  parsePeerList,
  peerAddress,
  sortPeers,
} from '~/pages/torrents/details/peers'

const peer = (ip: string, port: number, more: Partial<Peer> = {}): Partial<Peer> => ({ ip, port, client: 'qBittorrent', dl_speed: 0, ...more })

describe('mergePeers', () => {
  it('takes a full update, then merges changed fields and drops removed peers', () => {
    const s1 = mergePeers(emptyPeers(), {
      rid: 1,
      full_update: true,
      show_flags: true,
      peers: { '1.2.3.4:6881': peer('1.2.3.4', 6881, { dl_speed: 10 }), '5.6.7.8:51413': peer('5.6.7.8', 51413) },
    })
    expect(s1.rid).toBe(1)
    expect(s1.showFlags).toBe(true)
    expect(Object.keys(s1.peers)).toEqual(['1.2.3.4:6881', '5.6.7.8:51413'])
    expect(s1.peers['1.2.3.4:6881']).toMatchObject({ ip: '1.2.3.4', port: 6881, dl_speed: 10, uploaded: 0, flags: '' })

    const s2 = mergePeers(s1, { rid: 2, peers: { '1.2.3.4:6881': { dl_speed: 99 } }, peers_removed: ['5.6.7.8:51413'] })
    expect(s2.rid).toBe(2)
    expect(s2.showFlags).toBe(true) // kept when the answer leaves it out
    expect(s2.peers['1.2.3.4:6881']).toMatchObject({ ip: '1.2.3.4', client: 'qBittorrent', dl_speed: 99 })
    expect(s2.peers['5.6.7.8:51413']).toBeUndefined()
    // the old state is untouched
    expect(s1.peers['1.2.3.4:6881']!.dl_speed).toBe(10)
  })

  it('keeps the objects of peers that did not change and replaces everything on a new full update', () => {
    const s1 = mergePeers(emptyPeers(), { rid: 1, full_update: true, peers: { a: peer('1.1.1.1', 1), b: peer('2.2.2.2', 2) } })
    const s2 = mergePeers(s1, { rid: 2, peers: { a: { progress: 0.5 } } })
    expect(s2.peers.b).toBe(s1.peers.b)
    expect(s2.peers.a).not.toBe(s1.peers.a)
    const s3 = mergePeers(s2, { rid: 3, full_update: true, peers: { c: peer('3.3.3.3', 3) } })
    expect(Object.keys(s3.peers)).toEqual(['c'])
  })
})

describe('peer helpers', () => {
  it('turns country codes into flags', () => {
    expect(flagEmoji('cn')).toBe('🇨🇳')
    expect(flagEmoji('US')).toBe('🇺🇸')
    expect(flagEmoji('')).toBe('')
    expect(flagEmoji('EUR')).toBe('')
    expect(flagEmoji(undefined)).toBe('')
  })

  it('writes addresses with IPv6 in brackets', () => {
    expect(peerAddress('1.2.3.4', 80)).toBe('1.2.3.4:80')
    expect(peerAddress('2001:db8::1', 6881)).toBe('[2001:db8::1]:6881')
  })

  it('parses typed peers', () => {
    expect(parsePeer(' 10.0.0.1:6881 ')).toBe('10.0.0.1:6881')
    expect(parsePeer('[2001:DB8::1]:51413')).toBe('[2001:db8::1]:51413')
    expect(parsePeer('256.0.0.1:1')).toBeNull()
    expect(parsePeer('10.0.0.1')).toBeNull()
    expect(parsePeer('10.0.0.1:0')).toBeNull()
    expect(parsePeer('10.0.0.1:70000')).toBeNull()
    expect(parsePeer('2001:db8::1:6881')).toBeNull()
    expect(parsePeer('[zz::1]:1')).toBeNull()
    expect(parsePeer('host.example:1')).toBeNull()
    expect(parsePeerList('1.1.1.1:1\n\n  2.2.2.2:2, 1.1.1.1:1\nbad')).toEqual({ peers: ['1.1.1.1:1', '2.2.2.2:2'], bad: ['bad'] })
  })

  it('sorts by a column, ties by address, IPv4 numerically before IPv6', () => {
    expect(ipSortKey('10.0.0.2') < ipSortKey('10.0.0.10')).toBe(true)
    expect(ipSortKey('99.0.0.1') < ipSortKey('::1')).toBe(true)
    const peers = {
      x: { ...(peer('10.0.0.10', 1, { dl_speed: 5 }) as Peer) },
      y: { ...(peer('10.0.0.2', 1, { dl_speed: 5 }) as Peer) },
      z: { ...(peer('::1', 1, { dl_speed: 9 }) as Peer) },
    }
    expect(sortPeers(peers, undefined)).toEqual(['y', 'x', 'z'])
    expect(sortPeers(peers, { col: 'dl_speed', desc: true })).toEqual(['z', 'y', 'x'])
    expect(sortPeers(peers, { col: 'bogus', desc: false })).toEqual(['y', 'x', 'z'])
  })
})

describe('addPeersResult', () => {
  const H = 'abcdef0123456789abcdef0123456789abcdef01'
  it('reads what the server says it added for the torrent', () => {
    expect(addPeersResult(JSON.stringify({ [H]: { added: 2, failed: 1 } }), H)).toEqual({ added: 2, failed: 1 })
    expect(addPeersResult(JSON.stringify({ [H]: { added: 0 } }), H)).toEqual({ added: 0, failed: 0 })
  })
  it('gives null for an answer that is not that (older servers, another torrent, junk)', () => {
    expect(addPeersResult('', H)).toBeNull()
    expect(addPeersResult('Ok.', H)).toBeNull()
    expect(addPeersResult(JSON.stringify({ other: { added: 1, failed: 0 } }), H)).toBeNull()
    expect(addPeersResult(JSON.stringify({ [H]: { added: 'x' } }), H)).toBeNull()
    expect(addPeersResult('null', H)).toBeNull()
  })
})
