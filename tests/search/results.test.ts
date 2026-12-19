import { describe, expect, it } from 'vitest'
import type { SearchResult } from '~/api/types'
import {
  downloadUrls,
  engineLabel,
  formatCount,
  hostOf,
  isRangeFilter,
  NO_RANGE,
  parseAmount,
  parseSources,
  rangeActive,
  resultMatcher,
  safeLink,
  sortRows,
  validAmount,
  type ResultRow,
} from '~/pages/search/results'

const GiB = 1024 ** 3
const MiB = 1024 ** 2

const res = (o: Partial<SearchResult>): SearchResult => ({
  descrLink: '',
  fileName: 'x',
  fileSize: 0,
  fileUrl: '',
  nbLeechers: 0,
  nbSeeders: 0,
  siteUrl: '',
  ...o,
})
const rows = (list: Partial<SearchResult>[]): ResultRow[] => list.map((o, i) => ({ key: String(i), r: res(o) }))
const names = (list: ResultRow[]) => list.map((x) => x.r.fileName)

describe('amounts and the persisted filter', () => {
  it('parses typed numbers', () => {
    expect(parseAmount('')).toBeNull()
    expect(parseAmount('  ')).toBeNull()
    expect(parseAmount('1.5')).toBe(1.5)
    expect(parseAmount('1,5')).toBe(1.5)
    expect(parseAmount('-1')).toBeNaN()
    expect(parseAmount('abc')).toBeNaN()
    expect(validAmount('')).toBe(true)
    expect(validAmount('x')).toBe(false)
  })
  it('checks the stored shape', () => {
    expect(isRangeFilter(NO_RANGE)).toBe(true)
    expect(isRangeFilter({ ...NO_RANGE, minUnit: 'PB' })).toBe(false)
    expect(isRangeFilter(null)).toBe(false)
    expect(isRangeFilter({ minSize: 1 })).toBe(false)
  })
  it('knows when a bound is in force', () => {
    expect(rangeActive(NO_RANGE)).toBe(false)
    expect(rangeActive({ ...NO_RANGE, minSize: 'abc' })).toBe(false)
    expect(rangeActive({ ...NO_RANGE, minSeeds: '0' })).toBe(false)
    expect(rangeActive({ ...NO_RANGE, minSeeds: '3' })).toBe(true)
    expect(rangeActive({ ...NO_RANGE, maxSize: '2' })).toBe(true)
  })
})

describe('resultMatcher', () => {
  const list = rows([
    { fileName: 'Ubuntu 24.04 Desktop amd64', fileSize: 6 * GiB, nbSeeders: 120 },
    { fileName: 'ubuntu server arm64', fileSize: 2 * GiB, nbSeeders: 4 },
    { fileName: 'Debian netinst', fileSize: 600 * MiB, nbSeeders: -1 },
    { fileName: 'Unknown size ubuntu', fileSize: -1, nbSeeders: 50 },
  ])
  const pass = (text: string, f = NO_RANGE) => names(list.filter((x) => resultMatcher(text, f)(x.r)))

  it('needs every word, in any case', () => {
    expect(pass('UBUNTU')).toEqual(['Ubuntu 24.04 Desktop amd64', 'ubuntu server arm64', 'Unknown size ubuntu'])
    expect(pass('ubuntu  arm64')).toEqual(['ubuntu server arm64'])
    expect(pass('')).toHaveLength(4)
  })
  it('bounds the size in the chosen units; unknown sizes fail a bound', () => {
    expect(pass('', { ...NO_RANGE, minSize: '1', minUnit: 'GiB' })).toEqual(['Ubuntu 24.04 Desktop amd64', 'ubuntu server arm64'])
    expect(pass('', { ...NO_RANGE, maxSize: '700', maxUnit: 'MiB' })).toEqual(['Debian netinst'])
    expect(pass('', { ...NO_RANGE, minSize: '1', minUnit: 'GiB', maxSize: '3', maxUnit: 'GiB' })).toEqual(['ubuntu server arm64'])
  })
  it('needs enough seeders; ignores what cannot be read', () => {
    expect(pass('', { ...NO_RANGE, minSeeds: '10' })).toEqual(['Ubuntu 24.04 Desktop amd64', 'Unknown size ubuntu'])
    expect(pass('', { ...NO_RANGE, minSeeds: 'many', minSize: '?' })).toHaveLength(4)
  })
})

describe('sortRows', () => {
  const list = rows([
    { fileName: 'b file10', fileSize: 10, nbSeeders: 5, siteUrl: 'https://zeta.example' },
    { fileName: 'a', fileSize: -1, nbSeeders: 5, siteUrl: 'https://alpha.example' },
    { fileName: 'b file2', fileSize: 30, nbSeeders: -1, siteUrl: 'https://mid.example', pubDate: 100 },
  ])
  const eng = (r: SearchResult) => hostOf(r.siteUrl)

  it('sorts names naturally and both ways', () => {
    expect(names(sortRows(list, { col: 'name', desc: false }, eng))).toEqual(['a', 'b file2', 'b file10'])
    expect(names(sortRows(list, { col: 'name', desc: true }, eng))).toEqual(['b file10', 'b file2', 'a'])
  })
  it('sorts numbers with unknown as smallest, ties by name', () => {
    expect(names(sortRows(list, { col: 'size', desc: true }, eng))).toEqual(['b file2', 'b file10', 'a'])
    expect(names(sortRows(list, { col: 'seeds', desc: true }, eng))).toEqual(['a', 'b file10', 'b file2'])
    expect(names(sortRows(list, { col: 'pub', desc: true }, eng))[0]).toBe('b file2')
  })
  it('sorts by engine label and survives an unknown column', () => {
    expect(names(sortRows(list, { col: 'engine', desc: false }, eng))).toEqual(['a', 'b file2', 'b file10'])
    expect(names(sortRows(list, { col: 'nope', desc: false }, eng))).toEqual(['a', 'b file2', 'b file10'])
  })
  it('does not touch its input', () => {
    const before = names(list)
    sortRows(list, { col: 'size', desc: true }, eng)
    expect(names(list)).toEqual(before)
  })
})

describe('links', () => {
  it('only lets http(s) through as hrefs', () => {
    expect(safeLink('https://example.org/t/1')).toBe('https://example.org/t/1')
    expect(safeLink('http://example.org')).toBe('http://example.org/')
    expect(safeLink('javascript:alert(1)')).toBeUndefined()
    expect(safeLink('data:text/html,hi')).toBeUndefined()
    expect(safeLink('magnet:?xt=urn:btih:abc')).toBeUndefined()
    expect(safeLink('not a url')).toBeUndefined()
    expect(safeLink(undefined)).toBeUndefined()
  })
  it('names the engine by plugin, else by site host', () => {
    const names = new Map([['piratebay', 'The Pirate Bay']])
    expect(engineLabel(res({ engineName: 'piratebay', siteUrl: 'https://tpb.example' }), names)).toBe('The Pirate Bay')
    expect(engineLabel(res({ engineName: 'other' }), names)).toBe('other')
    expect(engineLabel(res({ siteUrl: 'https://www.example.org:8443' }), names)).toBe('www.example.org:8443')
    expect(engineLabel(res({ siteUrl: 'weird' }), names)).toBe('weird')
  })
  it('collects distinct download links', () => {
    const list = rows([{ fileUrl: 'magnet:?xt=1' }, { fileUrl: ' magnet:?xt=1 ' }, { fileUrl: '' }, { fileUrl: 'https://x/t.torrent' }])
    expect(downloadUrls(list)).toEqual(['magnet:?xt=1', 'https://x/t.torrent'])
  })
  it('formats unknown counts', () => {
    expect(formatCount(-1)).toBe('—')
    expect(formatCount(0)).toBe('0')
    expect(formatCount(42)).toBe('42')
  })
})

describe('parseSources', () => {
  it('keeps links and .py paths, one per line, once', () => {
    const r = parseSources('https://a.example/x.py\n\n  /home/me/My Plugins/y.py \nhttps://a.example/x.py\r\nftp://nope\nplugin')
    expect(r.sources).toEqual(['https://a.example/x.py', '/home/me/My Plugins/y.py'])
    expect(r.bad).toEqual(['ftp://nope', 'plugin'])
  })
  it('finds nothing in blank text', () => {
    expect(parseSources(' \n ')).toEqual({ sources: [], bad: [] })
  })
})
