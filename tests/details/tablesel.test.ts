import { describe, expect, it } from 'vitest'
import { cycleSort } from '~/pages/torrents/details/layout'
import { isMenuKey, isModLetter, keySelAction, sameList, shortcutLabel, shortcutLetter } from '~/pages/torrents/details/tablesel'

const key = (k: string, mods: Partial<Record<'shiftKey' | 'ctrlKey' | 'metaKey' | 'altKey', boolean>> = {}) => ({
  key: k,
  shiftKey: false,
  ctrlKey: false,
  metaKey: false,
  altKey: false,
  ...mods,
})

describe('keySelAction', () => {
  it('maps arrows, paging, Home / End, Space, Ctrl+A and Escape', () => {
    expect(keySelAction(key('ArrowDown'))).toEqual({ t: 'move', delta: 1, extend: false, keep: false })
    expect(keySelAction(key('ArrowUp', { shiftKey: true }))).toEqual({ t: 'move', delta: -1, extend: true, keep: false })
    expect(keySelAction(key('ArrowDown', { ctrlKey: true }))).toEqual({ t: 'move', delta: 1, extend: false, keep: true })
    expect(keySelAction(key('PageDown'), 7)).toEqual({ t: 'move', delta: 7, extend: false })
    expect(keySelAction(key('End', { shiftKey: true }))).toEqual({ t: 'end', extend: true })
    expect(keySelAction(key(' '))).toEqual({ t: 'space' })
    expect(keySelAction(key('a', { metaKey: true }))).toEqual({ t: 'all' })
    expect(keySelAction(key('a'))).toBeNull()
    expect(keySelAction(key('Escape'))).toEqual({ t: 'clear' })
    expect(keySelAction(key('ArrowDown', { altKey: true }))).toBeNull()
    expect(keySelAction(key('Delete'))).toBeNull()
  })

  it('takes Ctrl/⌘ letters from the physical key only on layouts without Latin letters', () => {
    // Russian: Ctrl+A types "ф".
    expect(keySelAction({ ...key('ф', { ctrlKey: true }), code: 'KeyA' })).toEqual({ t: 'all' })
    expect(keySelAction({ ...key('ф'), code: 'KeyA' })).toBeNull()
    // AZERTY: the physical A key is Q there, and Q is not "select all".
    expect(keySelAction({ ...key('q', { ctrlKey: true }), code: 'KeyA' })).toBeNull()
    expect(keySelAction({ ...key('a', { ctrlKey: true }), code: 'KeyQ' })).toEqual({ t: 'all' })
    expect(shortcutLetter({ key: 'с', code: 'KeyC' })).toBe('c')
    expect(shortcutLetter({ key: 'Enter', code: 'Enter' })).toBe('')
    expect(isModLetter({ ...key('с', { metaKey: true }), code: 'KeyC' }, 'c')).toBe(true)
    expect(isModLetter({ ...key('c', { ctrlKey: true, shiftKey: true }), code: 'KeyC' }, 'c')).toBe(false)
    expect(isModLetter({ ...key('c'), code: 'KeyC' }, 'c')).toBe(false)
  })

  it('writes shortcut hints the way the system does', () => {
    expect(shortcutLabel('C', 'MacIntel')).toBe('⌘C')
    expect(shortcutLabel('C', 'Win32')).toBe('Ctrl+C')
    expect(shortcutLabel('C', 'Linux x86_64')).toBe('Ctrl+C')
  })

  it('knows the menu keys', () => {
    expect(isMenuKey({ key: 'ContextMenu', shiftKey: false })).toBe(true)
    expect(isMenuKey({ key: 'F10', shiftKey: true })).toBe(true)
    expect(isMenuKey({ key: 'F10', shiftKey: false })).toBe(false)
  })

  it('compares lists item by item', () => {
    expect(sameList(['a', 'b'], ['a', 'b'])).toBe(true)
    expect(sameList(['a', 'b'], ['b', 'a'])).toBe(false)
    expect(sameList([], [])).toBe(true)
  })
})

describe('cycleSort', () => {
  it('goes ascending, descending, then back to the table order', () => {
    expect(cycleSort(undefined, 'name')).toEqual({ col: 'name', desc: false })
    expect(cycleSort({ col: 'name', desc: false }, 'name')).toEqual({ col: 'name', desc: true })
    expect(cycleSort({ col: 'name', desc: true }, 'name')).toBeUndefined()
    expect(cycleSort({ col: 'name', desc: true }, 'size')).toEqual({ col: 'size', desc: false })
  })

  it('starts numbers high when asked', () => {
    expect(cycleSort(undefined, 'size', true)).toEqual({ col: 'size', desc: true })
    expect(cycleSort({ col: 'size', desc: true }, 'size', true)).toEqual({ col: 'size', desc: false })
    expect(cycleSort({ col: 'size', desc: false }, 'size', true)).toBeUndefined()
  })
})
