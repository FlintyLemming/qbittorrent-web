import { afterEach, describe, expect, it, vi } from 'vitest'
import * as torrents from '~/api/torrents'
import { setApiVersion } from '~/api/version'

/** Each request's form body, as the server would read it. */
function capture() {
  const f = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(null, { status: 204 }))
  return () => f.mock.calls.map(([url, init]) => ({ path: String(url).replace(/^.*api\/v2\//, ''), body: Object.fromEntries(new URLSearchParams(String(init?.body))) }))
}

afterEach(() => {
  vi.restoreAllMocks()
  setApiVersion('2.11.0')
})

describe('requests that changed up to Web API 2.16.2 (qBittorrent 5.3)', () => {
  it('always sends the share-limit action and mode (required since 2.12 / 2.15.3)', async () => {
    const sent = capture()
    await torrents.setShareLimits(['a'], 2, -2, -1)
    await torrents.setShareLimits(['a'], -2, 60, -2, { action: 'Stop', mode: 'MatchAll' })
    expect(sent()[0]!.body).toMatchObject({ hashes: 'a', ratioLimit: '2', shareLimitAction: 'Default', shareLimitsMode: 'Default' })
    expect(sent()[1]!.body).toMatchObject({ shareLimitAction: 'Stop', shareLimitsMode: 'MatchAll', seedingTimeLimit: '60' })
  })

  it('edits a tracker with url (2.13+) or origUrl (before), sending only what changed', async () => {
    const sent = capture()
    setApiVersion('2.16.2')
    await torrents.editTracker('h', 'udp://a/x', { tier: 3 })
    setApiVersion('2.11.2')
    await torrents.editTracker('h', 'udp://a/x', { newUrl: 'udp://b/x' })
    await torrents.editTracker('h', 'udp://a/x', { tier: 3 }) // nothing an old server can do
    expect(sent()).toEqual([
      { path: 'torrents/editTracker', body: { hash: 'h', url: 'udp://a/x', tier: '3' } },
      { path: 'torrents/editTracker', body: { hash: 'h', origUrl: 'udp://a/x', newUrl: 'udp://b/x' } },
    ])
  })

  it('percent-encodes tracker URLs for servers that decode them (5.1+, 2.11.4)', async () => {
    const sent = capture()
    setApiVersion('2.11.2')
    await torrents.removeTrackers('h', ['http://t/a?x=1%2F'])
    setApiVersion('2.16.2')
    await torrents.removeTrackers('h', ['http://t/a?x=1%2F', 'udp://u:80'])
    expect(sent()[0]!.body.urls).toBe('http://t/a?x=1%2F')
    expect(sent()[1]!.body.urls).toBe('http%3A%2F%2Ft%2Fa%3Fx%3D1%252F|udp%3A%2F%2Fu%3A80')
  })

  it('puts a category back on the global download path with an empty downloadPathEnabled', async () => {
    const sent = capture()
    await torrents.editCategory('tv', '/mnt/tv', null)
    await torrents.editCategory('tv', '/mnt/tv', '/tmp/tv')
    await torrents.editCategory('tv', '/mnt/tv')
    expect(sent().map((r) => r.body)).toEqual([
      { category: 'tv', savePath: '/mnt/tv', downloadPathEnabled: '' },
      { category: 'tv', savePath: '/mnt/tv', downloadPath: '/tmp/tv', downloadPathEnabled: 'true' },
      { category: 'tv', savePath: '/mnt/tv' },
    ])
  })

  it('sends skip_checking and its 2.16 name seedMode together', async () => {
    const f = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('{"success_count":1}', { status: 200 }))
    await torrents.add({ urls: 'magnet:?xt=urn:btih:' + 'a'.repeat(40), skip_checking: true })
    const form = f.mock.calls[0]![1]!.body as FormData
    expect(form.get('skip_checking')).toBe('true')
    expect(form.get('seedMode')).toBe('true')
  })
})
