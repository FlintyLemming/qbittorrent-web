/** app/*: versions, build info, preferences, paths and network interfaces, directory listing, shutdown. */
import { isAbsolute } from './fs'
import { badRequest, json, notFound, ok, text } from './http'
import { mergePreferences, prefBool, prefStr } from './prefs'
import { action, reader, type Routes } from './route'
import { API_5_1, API_SEED_MODE, atLeast } from './version'
import { autoDownload } from './rss'
import type { World } from './state'

const INTERFACES: { name: string; value: string; addresses: string[] }[] = [
  { name: 'eth0', value: 'eth0', addresses: ['192.168.1.20', '2001:db8:2c4e::20', 'fe80::a00:27ff:fe4e:66a1'] },
  { name: 'wg0', value: 'wg0', addresses: ['10.8.0.2'] },
  { name: 'docker0', value: 'docker0', addresses: ['172.17.0.1'] },
  { name: 'lo', value: 'lo', addresses: ['127.0.0.1', '::1'] },
]

/** What changing some preferences does beyond storing them. */
function applyPreferenceEffects(w: World, changed: readonly string[], now: number): void {
  const has = (k: string) => changed.includes(k)
  if (has('banned_IPs')) {
    w.banned.clear()
    for (const ip of prefStr(w.prefs, 'banned_IPs').split(/[\n,]/)) if (ip.trim()) w.banned.add(ip.trim())
  }
  if (has('use_subcategories') && prefBool(w.prefs, 'use_subcategories')) {
    for (const name of [...w.categories.keys()]) w.ensureCategory(name)
  }
  if (has('save_path') || has('temp_path') || has('temp_path_enabled')) {
    // "When Default Save Path changed": relocate auto-managed torrents, or switch them to manual.
    const relocate = prefBool(w.prefs, 'save_path_changed_tmm_enabled')
    for (const t of w.torrents.values()) {
      if (!t.autoTmm) continue
      if (relocate) w.relocateAuto(t)
      else t.autoTmm = false
    }
  }
  if (has('scheduler_enabled') || changed.some((k) => k.startsWith('schedule'))) w.scheduleOn = null
  if (has('rss_auto_downloading_enabled') || has('rss_processing_enabled')) autoDownload(w, now)
}

export const appRoutes: Routes = {
  'app/version': reader((c) => text(c.w.profile.app)),
  'app/webapiVersion': reader((c) => text(c.w.profile.api)),
  'app/buildInfo': reader((c) =>
    json(
      atLeast(c.w.profile, API_SEED_MODE)
        ? { bitness: 64, boost: '1.89.0', libtorrent: '2.0.11.0', openssl: '3.5.4', platform: 'linux', qt: '6.10.1', zlib: '1.3.1' }
        : { bitness: 64, boost: '1.86.0', libtorrent: '2.0.10.0', openssl: '3.4.0', platform: 'linux', qt: c.w.profile.legacy ? '6.6.3' : '6.7.3', zlib: '1.3.1' },
    ),
  ),
  'app/shutdown': action((c) => {
    // The "server" goes away for a while, then comes back with no sessions (as after a restart).
    c.w.downUntil = c.now + 30_000
    c.w.sessions.clear()
    return ok()
  }),
  'app/preferences': reader((c) => json(c.w.prefs)),
  'app/setPreferences': action((c) => {
    let parsed: unknown
    try {
      parsed = JSON.parse(c.p.need('json'))
    } catch {
      throw badRequest('Invalid JSON')
    }
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) throw badRequest('Invalid JSON')
    const { changed, password, error } = mergePreferences(c.w.prefs, parsed as Record<string, unknown>, c.w.profile.api)
    if (password !== undefined) c.w.password = password
    applyPreferenceEffects(c.w, changed, c.now)
    if (error) throw badRequest(error)
    return ok()
  }),
  'app/defaultSavePath': reader((c) => text(c.w.defaultSavePath())),
  'app/networkInterfaceList': reader(() => json(INTERFACES.map(({ name, value }) => ({ name, value })))),
  'app/networkInterfaceAddressList': reader((c) => {
    const iface = c.p.get('iface') ?? ''
    const list = iface ? (INTERFACES.find((i) => i.value === iface)?.addresses ?? []) : INTERFACES.flatMap((i) => i.addresses)
    return json(list)
  }),
  'app/getDirectoryContent': reader(
    (c) => {
      const dir = c.p.need('dirPath').trim()
      const mode = c.p.get('mode') ?? 'all'
      if (!dir || !isAbsolute(dir)) throw badRequest('Invalid directory path')
      if (mode !== 'all' && mode !== 'dirs' && mode !== 'files') throw badRequest('Invalid mode, allowed values: all, dirs, files')
      const fs = c.w.disk()
      if (!fs.isDir(dir)) throw notFound('Directory does not exist')
      return json(fs.list(dir, mode))
    },
    { since: '2.11.0' },
  ),
  'app/sendTestEmail': action(() => ok(), { since: '2.11.0' }),
  'app/cookies': reader((c) => json(c.w.cookies), { since: API_5_1 }),
  'app/setCookies': action(
    (c) => {
      let parsed: unknown
      try {
        parsed = JSON.parse(c.p.need('cookies'))
      } catch {
        throw badRequest('Invalid cookies')
      }
      if (!Array.isArray(parsed)) throw badRequest('Invalid cookies')
      const str = (v: unknown) => (typeof v === 'string' ? v : '')
      c.w.cookies = parsed
        .filter((x): x is Record<string, unknown> => typeof x === 'object' && x !== null && typeof (x as { name?: unknown }).name === 'string')
        .map((x) => ({
          domain: str(x.domain),
          expirationDate: typeof x.expirationDate === 'number' ? x.expirationDate : 0,
          name: str(x.name),
          path: str(x.path),
          value: str(x.value),
        }))
      return ok()
    },
    { since: API_5_1 },
  ),
}
