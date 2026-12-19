import { describe, expect, it } from 'vitest'
import { isMenuKey, keyAction, modShortcut, type KeyLike } from '~/pages/search/grid'

const key = (k: string, o: Partial<KeyLike> = {}): KeyLike => ({ key: k, ctrlKey: false, metaKey: false, shiftKey: false, altKey: false, ...o })

describe('grid keys', () => {
  it('moves, extends and keeps', () => {
    expect(keyAction(key('ArrowDown'), 10)).toEqual({ t: 'move', delta: 1, extend: false, keep: false })
    expect(keyAction(key('ArrowUp', { shiftKey: true }), 10)).toEqual({ t: 'move', delta: -1, extend: true, keep: false })
    expect(keyAction(key('ArrowDown', { ctrlKey: true }), 10)).toEqual({ t: 'move', delta: 1, extend: false, keep: true })
    expect(keyAction(key('PageDown'), 12)).toEqual({ t: 'move', delta: 12, extend: false })
    expect(keyAction(key('PageUp'), 0)).toEqual({ t: 'move', delta: -1, extend: false })
    expect(keyAction(key('End', { shiftKey: true }), 10)).toEqual({ t: 'end', extend: true })
  })
  it('selects all, toggles and clears', () => {
    expect(keyAction(key('a', { metaKey: true }), 10)).toEqual({ t: 'all' })
    expect(keyAction(key('a'), 10)).toBeNull()
    expect(keyAction(key(' '), 10)).toEqual({ t: 'space' })
    expect(keyAction(key('Escape'), 10)).toEqual({ t: 'clear' })
    expect(keyAction(key('ArrowDown', { altKey: true }), 10)).toBeNull()
    expect(keyAction(key('Enter'), 10)).toBeNull()
  })
  it('knows the menu keys', () => {
    expect(isMenuKey(key('ContextMenu'))).toBe(true)
    expect(isMenuKey(key('F10', { shiftKey: true }))).toBe(true)
    expect(isMenuKey(key('F10'))).toBe(false)
  })
  it('writes Ctrl/⌘ shortcuts as the platform does', () => {
    expect(modShortcut('C', 'MacIntel')).toBe('⌘C')
    expect(modShortcut('C', 'iPhone')).toBe('⌘C')
    expect(modShortcut('C', 'Win32')).toBe('Ctrl+C')
    expect(modShortcut('C', 'Linux x86_64')).toBe('Ctrl+C')
  })
})
