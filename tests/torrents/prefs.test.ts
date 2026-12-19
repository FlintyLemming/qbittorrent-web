import { beforeEach, describe, expect, it, vi } from 'vitest'

describe('torrents prefs', () => {
  beforeEach(() => {
    localStorage.clear()
    vi.resetModules()
  })

  it('moves the values kept under the old keys to the new ones', async () => {
    localStorage.setItem('qbw.torrents.sideWidth', '300')
    localStorage.setItem('qbw.torrents.detailsHeight', '333')
    localStorage.setItem('qbw.torrents.detailsOpen', 'false')
    localStorage.setItem('qbw.torrents.folded', '["tags","cat:Linux"]')
    const p = await import('~/pages/torrents/prefs')
    expect(p.sideWidth()).toBe(300)
    expect(p.detailsHeight()).toBe(333)
    expect(p.detailsOpen()).toBe(false)
    expect(p.folded()).toEqual(['tags', 'cat:Linux'])
    expect(localStorage.getItem('qbw.torrents.side.width')).toBe('300')
    expect(localStorage.getItem('qbw.torrents.details.height')).toBe('333')
    expect(localStorage.getItem('qbw.torrents.details.open')).toBe('false')
    expect(localStorage.getItem('qbw.torrents.side.collapsed')).toBe('["tags","cat:Linux"]')
    for (const old of ['sideWidth', 'detailsHeight', 'detailsOpen', 'folded']) expect(localStorage.getItem('qbw.torrents.' + old)).toBeNull()
  })

  it('stores under the new keys', async () => {
    const p = await import('~/pages/torrents/prefs')
    expect(p.sideWidth()).toBe(210)
    p.setSideWidth(250)
    p.toggleFolded('status')
    expect(localStorage.getItem('qbw.torrents.side.width')).toBe('250')
    expect(localStorage.getItem('qbw.torrents.side.collapsed')).toBe('["status"]')
  })
})
