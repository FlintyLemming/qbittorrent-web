import { describe, expect, it } from 'vitest'
import type { SearchPlugin } from '~/api/types'
import { pluginCategories, pluginDiff, pluginSignature, scopePlugins, sortPlugins, unionCategories } from '~/pages/search/options'

const plugin = (o: Partial<SearchPlugin> & { name: string }): SearchPlugin => ({
  enabled: true,
  fullName: o.name.toUpperCase(),
  supportedCategories: [{ id: 'all', name: 'All categories' }],
  url: `https://${o.name}.example`,
  version: '1.0',
  ...o,
})

const a = plugin({
  name: 'alpha',
  supportedCategories: [
    { id: 'all', name: 'All categories' },
    { id: 'movies', name: 'Movies' },
    { id: 'tv', name: 'TV shows' },
  ],
})
const b = plugin({
  name: 'beta',
  enabled: false,
  supportedCategories: [
    { id: 'all', name: 'All' },
    { id: 'tv', name: 'Television' },
    { id: 'books', name: 'Books' },
  ],
})
// A server before 4.3 sent plain ids.
const legacy = { ...plugin({ name: 'gamma' }), supportedCategories: ['all', 'music', 'music'] } as unknown as SearchPlugin

describe('categories', () => {
  it('drops "all", reads old servers, dedupes', () => {
    expect(pluginCategories(a).map((c) => c.id)).toEqual(['movies', 'tv'])
    expect(pluginCategories(legacy)).toEqual([{ id: 'music', name: 'music' }])
    expect(pluginCategories({ ...a, supportedCategories: undefined } as unknown as SearchPlugin)).toEqual([])
  })
  it('unites the categories of a scope', () => {
    expect(unionCategories([a, b]).map((c) => c.id)).toEqual(['movies', 'tv', 'books'])
    expect(unionCategories([a, b]).find((c) => c.id === 'tv')?.name).toBe('TV shows')
  })
  it('scopes like qBittorrent: all, enabled, one', () => {
    expect(scopePlugins([a, b], 'all')).toHaveLength(2)
    expect(scopePlugins([a, b], 'enabled')).toEqual([a])
    expect(scopePlugins([a, b], 'beta')).toEqual([b])
    expect(scopePlugins([a, b], 'gone')).toEqual([])
  })
})

describe('plugin table', () => {
  it('sorts by name, by flags and by counts', () => {
    expect(sortPlugins([b, a], { col: 'name', desc: false }).map((p) => p.name)).toEqual(['alpha', 'beta'])
    expect(sortPlugins([a, b], { col: 'enabled', desc: false }).map((p) => p.name)).toEqual(['beta', 'alpha'])
    expect(sortPlugins([a, legacy], { col: 'cats', desc: true }).map((p) => p.name)).toEqual(['alpha', 'gamma'])
    const v = (version: string, name: string) => plugin({ name, version })
    expect(sortPlugins([v('1.10', 'x'), v('1.9', 'y')], { col: 'version', desc: false }).map((p) => p.version)).toEqual(['1.9', '1.10'])
  })
  it('tells what an install or update changed', () => {
    const before = [a, b]
    const after = [{ ...a, version: '1.1' }, plugin({ name: 'delta' })]
    expect(pluginDiff(before, after)).toEqual({ added: ['delta'], removed: ['beta'], updated: ['alpha'] })
    expect(pluginSignature([a, b])).toBe(pluginSignature([b, { ...a, enabled: false }]))
    expect(pluginSignature([a])).not.toBe(pluginSignature([{ ...a, version: '2' }]))
  })
})
