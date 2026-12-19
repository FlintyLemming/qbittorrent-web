import type { Cond, Opt, Section } from '../model'

/**
 * proxy_type is a name since qBittorrent 4.6 ("None", "SOCKS4", "SOCKS5", "HTTP"); before, a number with the
 * authentication folded in (-1 none, 1 HTTP, 2 SOCKS5, 3 HTTP + auth, 4 SOCKS5 + auth, 5 SOCKS4).
 */
export function proxyOptions(raw: unknown): readonly Opt[] {
  if (typeof raw === 'number')
    return [
      { value: '-1', label: 'o.proxy.none' },
      { value: '5', label: 'o.proxy.socks4' },
      { value: '2', label: 'o.proxy.socks5' },
      { value: '4', label: 'o.proxy.socks5_auth' },
      { value: '1', label: 'o.proxy.http' },
      { value: '3', label: 'o.proxy.http_auth' },
    ]
  return [
    { value: 'None', label: 'o.proxy.none' },
    { value: 'SOCKS4', label: 'o.proxy.socks4' },
    { value: 'SOCKS5', label: 'o.proxy.socks5' },
    { value: 'HTTP', label: 'o.proxy.http' },
  ]
}

const proxyOn: Cond = { key: 'proxy_type', not: ['None', '-1', '0'] }
/** SOCKS4 has no authentication, resolves names locally and serves BitTorrent only. */
const notSocks4: Cond = { key: 'proxy_type', not: ['SOCKS4', '5'] }

/** 连接: protocol, listening port, connection limits, I2P, proxy and IP filtering. */
export const connection: readonly Section[] = [
  {
    id: 'listen',
    fields: [
      {
        id: 'bittorrent_protocol',
        kind: 'select',
        options: [
          { value: '0', label: 'o.protocol.0' },
          { value: '1', label: 'o.protocol.1' },
          { value: '2', label: 'o.protocol.2' },
        ],
      },
      { id: 'listen_port', kind: 'number', min: 0, max: 65535, action: 'random-port', help: true },
      // 5.0+: SSL torrents are served on a port of their own.
      { id: 'ssl_enabled', kind: 'switch' },
      { id: 'ssl_listen_port', kind: 'number', min: 1, max: 65535, action: 'random-port', dependsOn: 'ssl_enabled' },
      { id: 'upnp', kind: 'switch' },
    ],
  },
  {
    id: 'limits',
    fields: [
      { id: 'max_connec', kind: 'limit', min: 1, offText: '500' },
      { id: 'max_connec_per_torrent', kind: 'limit', min: 1, offText: '100' },
      { id: 'max_uploads', kind: 'limit', min: 1, offText: '20' },
      { id: 'max_uploads_per_torrent', kind: 'limit', min: 1, offText: '4' },
    ],
  },
  {
    // libtorrent 2 only, as in qBittorrent's own options page.
    id: 'i2p',
    fields: [
      { id: 'i2p_enabled', kind: 'switch', lt: '2' },
      { id: 'i2p_address', kind: 'text', dependsOn: 'i2p_enabled', lt: '2' },
      { id: 'i2p_port', kind: 'number', min: 1, max: 65535, dependsOn: 'i2p_enabled', lt: '2' },
      { id: 'i2p_mixed_mode', kind: 'switch', help: true, dependsOn: 'i2p_enabled', lt: '2' },
      // 5.3+, libtorrent 2.1+.
      { id: 'i2p_pex_enabled', kind: 'switch', restart: true, dependsOn: 'i2p_enabled', lt: '2.1' },
    ],
  },
  {
    id: 'proxy',
    fields: [
      { id: 'proxy_type', kind: 'select', options: proxyOptions },
      { id: 'proxy_ip', kind: 'text', required: true, dependsOn: proxyOn },
      { id: 'proxy_port', kind: 'number', min: 1, max: 65535, dependsOn: proxyOn },
      { id: 'proxy_auth_enabled', kind: 'switch', dependsOn: [proxyOn, notSocks4] },
      { id: 'proxy_username', kind: 'text', dependsOn: [proxyOn, notSocks4, 'proxy_auth_enabled'] },
      {
        id: 'proxy_password',
        kind: 'password',
        presentIf: 'proxy_auth_enabled',
        dependsOn: [proxyOn, notSocks4, 'proxy_auth_enabled'],
      },
      { id: 'proxy_hostname_lookup', kind: 'switch', dependsOn: [proxyOn, notSocks4] },
      { id: 'proxy_bittorrent', kind: 'switch', dependsOn: proxyOn },
      { id: 'proxy_peer_connections', kind: 'switch', dependsOn: [proxyOn, 'proxy_bittorrent'] },
      // 4.x only: superseded by proxy_bittorrent / proxy_misc in 4.6.
      { id: 'proxy_torrents_only', kind: 'switch', dependsOn: proxyOn, unless: 'proxy_bittorrent' },
      // Qt's own requests (RSS, everything else) cannot go through SOCKS4.
      { id: 'proxy_rss', kind: 'switch', dependsOn: [proxyOn, notSocks4] },
      { id: 'proxy_misc', kind: 'switch', dependsOn: [proxyOn, notSocks4] },
    ],
  },
  {
    id: 'ipfilter',
    fields: [
      { id: 'ip_filter_enabled', kind: 'switch' },
      { id: 'ip_filter_path', kind: 'path', pathMode: 'files', required: true, dependsOn: 'ip_filter_enabled' },
      { id: 'ip_filter_trackers', kind: 'switch', dependsOn: 'ip_filter_enabled' },
      { id: 'banned_IPs', kind: 'textarea', help: true, rows: 5, mono: true },
    ],
  },
]
