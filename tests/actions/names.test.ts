import { describe, expect, it } from 'vitest'
import { splitTagInput, validTagName } from '~/lib/torrent'
import { categoryRows, nextTri, tagChanges, tagStates, validCategoryName } from '~/pages/torrents/dialogs/names'

describe('tag and category names', () => {
  it('validates tags and splits comma lists', () => {
    expect(validTagName('linux')).toBe(true)
    expect(validTagName('')).toBe(false)
    expect(validTagName('a,b')).toBe(false)
    expect(validTagName(' a')).toBe(false)
    expect(splitTagInput(' a, b,,a , c ')).toEqual(['a', 'b', 'c'])
  })

  it("validates category names as qBittorrent's isValidCategoryName", () => {
    for (const ok of ['movies', 'a/b', 'a b/c d']) expect(validCategoryName(ok), ok).toBe(true)
    for (const bad of ['', '/a', 'a/', 'a//b', 'a\\b']) expect(validCategoryName(bad), bad).toBe(false)
  })

  it('lists categories by name, nested ones indented under their parent', () => {
    const cats = [{ name: 'tv/hd' }, { name: 'Movies' }, { name: 'tv' }, { name: 'a10' }, { name: 'a9' }]
    expect(categoryRows(cats, false).map((r) => r.name)).toEqual(['a9', 'a10', 'Movies', 'tv', 'tv/hd'])
    expect(categoryRows(cats, true).find((r) => r.name === 'tv/hd')).toEqual({ name: 'tv/hd', label: 'hd', depth: 1 })
    expect(categoryRows(cats, false).find((r) => r.name === 'tv/hd')).toEqual({ name: 'tv/hd', label: 'tv/hd', depth: 0 })
  })
})

describe('tri-state tags', () => {
  const lists = [['a', 'b'], ['a'], []]
  it('tells which tags all, some or none of the torrents have', () => {
    expect(tagStates([['a', 'b'], ['a']], ['a', 'b', 'c'])).toEqual({ a: 'all', b: 'some', c: 'none' })
    expect(tagStates(lists, ['a'])).toEqual({ a: 'some' })
  })

  it('cycles on → off, and back to "some" only for a tag that started there', () => {
    expect(nextTri('some', 'some')).toBe('all')
    expect(nextTri('all', 'some')).toBe('none')
    expect(nextTri('none', 'some')).toBe('some')
    expect(nextTri('none', 'none')).toBe('all')
    expect(nextTri('all', 'all')).toBe('none')
    expect(nextTri('none', 'all')).toBe('all')
  })

  it('sends only what changed', () => {
    const initial = { a: 'all', b: 'some', c: 'none' } as const
    expect(tagChanges(initial, { a: 'all', b: 'some', c: 'none' })).toEqual({ add: [], remove: [] })
    expect(tagChanges(initial, { a: 'none', b: 'all', c: 'all', d: 'all' })).toEqual({ add: ['b', 'c', 'd'], remove: ['a'] })
    expect(tagChanges(initial, { a: 'all', b: 'none', c: 'none' })).toEqual({ add: [], remove: ['b'] })
  })
})
