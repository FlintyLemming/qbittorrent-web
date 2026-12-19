import { afterEach, describe, expect, it } from 'vitest'
import { hrefFor, initRouter, navigate, navigateGuarded, parseHash, route, setLeaveGuard } from '~/state/router'

const tick = () => new Promise((r) => setTimeout(r, 0))
const hashChange = async (hash: string) => {
  history.pushState(null, '', hash)
  window.dispatchEvent(new HashChangeEvent('hashchange'))
  await tick()
  await tick()
}

describe('hash routes', () => {
  it('parses pages, sub-paths and queries', () => {
    expect(parseHash('')).toMatchObject({ name: 'torrents', sub: '' })
    expect(parseHash('#/settings/downloads')).toMatchObject({ name: 'settings', sub: 'downloads' })
    const r = parseHash('#/rss/rules?pane=edit')
    expect(r).toMatchObject({ name: 'rss', sub: 'rules' })
    expect(r.query.get('pane')).toBe('edit')
    expect(parseHash('#/nowhere')).toMatchObject({ name: 'torrents' })
  })
  it('builds hrefs', () => {
    expect(hrefFor('/')).toBe('#/')
    expect(hrefFor('/log/peers', { a: '1', b: undefined })).toBe('#/log/peers?a=1')
  })
})

describe('leave guard', () => {
  afterEach(() => setLeaveGuard(null))

  it('passes the target route to the guard and stays when it says no', async () => {
    initRouter()
    navigate('/settings/speed')
    const asked: string[] = []
    setLeaveGuard((to) => {
      asked.push(`${to.name}/${to.sub}`)
      return false
    })
    await navigateGuarded('/log')
    expect(asked).toEqual(['log/'])
    expect(route().name).toBe('settings')
  })

  it('guards Back/Forward: puts the address back while the user says no', async () => {
    initRouter()
    navigate('/settings/speed')
    setLeaveGuard(() => false)
    await hashChange('#/log')
    expect(route()).toMatchObject({ name: 'settings', sub: 'speed' })
    expect(location.hash).toBe('#/settings/speed')
  })

  it('lets Back/Forward through without a guard', async () => {
    initRouter()
    navigate('/settings/speed')
    await hashChange('#/rss')
    expect(route().name).toBe('rss')
  })
})
