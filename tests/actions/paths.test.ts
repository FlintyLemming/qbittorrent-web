import { describe, expect, it } from 'vitest'
import { baseName, categorySavePath, completions, isAbsolute, joinPath, otherSavePaths, rememberPath, sepOf, splitForCompletion } from '~/lib/paths'

describe('server paths', () => {
  it('reads the separator from the path itself', () => {
    expect(sepOf('/data/x')).toBe('/')
    expect(sepOf('D:\\Downloads')).toBe('\\')
    expect(sepOf('C:')).toBe('\\')
    expect(sepOf('C:/mixed')).toBe('/')
    expect(isAbsolute('/a')).toBe(true)
    expect(isAbsolute('D:\\a')).toBe(true)
    expect(isAbsolute('\\\\nas\\share')).toBe(true)
    expect(isAbsolute('rel/a')).toBe(false)
  })

  it('joins and names', () => {
    expect(joinPath('/data', 'movies')).toBe('/data/movies')
    expect(joinPath('/data/', '/movies')).toBe('/data/movies')
    expect(joinPath('D:\\dl', 'tv/hd')).toBe('D:\\dl\\tv\\hd')
    expect(baseName('/a/b/')).toBe('b')
    expect(baseName('D:\\x\\y')).toBe('y')
  })

  it('splits what is typed into the folder to list and the name begun', () => {
    expect(splitForCompletion('/data/mov')).toEqual({ dir: '/data/', leaf: 'mov' })
    expect(splitForCompletion('/')).toEqual({ dir: '/', leaf: '' })
    expect(splitForCompletion('D:\\Down')).toEqual({ dir: 'D:\\', leaf: 'Down' })
    expect(splitForCompletion('relative')).toBeNull()
    expect(splitForCompletion('')).toBeNull()
  })

  it('offers matching folders as full paths to type on from', () => {
    const entries = ['/data/Movies', '/data/music', '/data/tv', '/data/Movies2']
    expect(completions(entries, '/data/', 'm')).toEqual(['/data/Movies/', '/data/Movies2/', '/data/music/'])
    expect(completions(['D:\\dl\\a'], 'D:\\dl\\', '')).toEqual(['D:\\dl\\a\\'])
    expect(completions(['sub'], '/x/', '')).toEqual(['/x/sub/']) // a bare name from an unexpected server
  })

  it('keeps recent paths most recent first, once each', () => {
    expect(rememberPath(['/a', '/b/'], '/b')).toEqual(['/b', '/a'])
    expect(rememberPath(['/a'], '  ')).toEqual(['/a'])
    expect(rememberPath(['1', '2', '3'], '4', 3)).toEqual(['4', '1', '2'])
  })

  it("resolves a category's save path as qBittorrent does", () => {
    expect(categorySavePath(undefined, '/dl')).toBe('/dl')
    expect(categorySavePath({ name: 'tv', savePath: '' }, '/dl')).toBe('/dl/tv')
    expect(categorySavePath({ name: 'tv/hd', savePath: '' }, '/dl')).toBe('/dl/tv/hd')
    expect(categorySavePath({ name: 'tv', savePath: 'shows' }, '/dl')).toBe('/dl/shows')
    expect(categorySavePath({ name: 'tv', savePath: '/mnt/tv' }, '/dl')).toBe('/mnt/tv')
  })

  it('lists the other save paths once each, A–Z', () => {
    expect(otherSavePaths(['/dl/tv', '/dl/Movies', '/dl/tv/', '', '/dl/movies 10', '/dl/movies 9'], ['/dl/tv', '/dl/tv/'])).toEqual([
      '/dl/Movies', '/dl/movies 9', '/dl/movies 10',
    ])
    expect(otherSavePaths(['/a', '/b'], ['/a', '/b'])).toEqual(['/a', '/b']) // a mixed selection leaves none out
    expect(otherSavePaths(['/a', '/b'])).toEqual(['/a', '/b'])
    expect(otherSavePaths(['/a/', '/b'], ['/a'])).toEqual(['/b'])
    // Roots keep their separator.
    expect(otherSavePaths(['/', 'D:\\', 'D:\\dl\\'], ['E:\\'])).toEqual(['/', 'D:\\', 'D:\\dl'])
  })
})
