import { describe, expect, it } from 'vitest'
import { createTypeahead, findByPrefix, listKeymap, shortcutLabel, type KeyLike } from '~/pages/torrents/keys'

const key = (k: string, o: Partial<KeyLike> = {}): KeyLike => ({
  key: k,
  code: '',
  ctrlKey: false,
  metaKey: false,
  shiftKey: false,
  altKey: false,
  isComposing: false,
  ...o,
})

describe('listKeymap', () => {
  it('moves, extends and keeps the selection with arrows and pages', () => {
    expect(listKeymap(key('ArrowDown'))).toEqual({ action: { t: 'move', delta: 1 } })
    expect(listKeymap(key('ArrowUp', { shiftKey: true }))).toEqual({ action: { t: 'move', delta: -1, extend: true } })
    expect(listKeymap(key('ArrowDown', { ctrlKey: true }))).toEqual({ action: { t: 'move', delta: 1, keep: true } })
    expect(listKeymap(key('PageDown'), 12)).toEqual({ action: { t: 'move', delta: 12 } })
    expect(listKeymap(key('End', { shiftKey: true }))).toEqual({ action: { t: 'end', extend: true } })
    expect(listKeymap(key('ArrowDown', { altKey: true }))).toBeNull()
  })

  it('maps the commands', () => {
    expect(listKeymap(key('Enter'))).toEqual({ command: 'open' })
    expect(listKeymap(key('Delete'))).toEqual({ command: 'delete' })
    expect(listKeymap(key('Backspace', { metaKey: true }))).toEqual({ command: 'delete' })
    expect(listKeymap(key('Backspace'))).toBeNull()
    expect(listKeymap(key('a', { ctrlKey: true }))).toEqual({ command: 'selectAll' })
    // A non-Latin layout still has the physical A key.
    expect(listKeymap(key('ф', { metaKey: true, code: 'KeyA' }))).toEqual({ command: 'selectAll' })
    expect(listKeymap(key('ContextMenu'))).toEqual({ command: 'menu' })
    expect(listKeymap(key('F10', { shiftKey: true }))).toEqual({ command: 'menu' })
    expect(listKeymap(key(' '))).toEqual({ action: { t: 'space' } })
    expect(listKeymap(key('Escape'))).toEqual({ action: { t: 'clear' } })
  })

  it('copies names with Ctrl/⌘+C and renames with F2', () => {
    expect(listKeymap(key('c', { ctrlKey: true }))).toEqual({ command: 'copy' })
    expect(listKeymap(key('C', { metaKey: true }))).toEqual({ command: 'copy' })
    expect(listKeymap(key('с', { ctrlKey: true, code: 'KeyC' }))).toEqual({ command: 'copy' })
    expect(listKeymap(key('c', { ctrlKey: true, shiftKey: true }))).toBeNull()
    expect(listKeymap(key('c', { ctrlKey: true, altKey: true }))).toBeNull()
    expect(listKeymap(key('F2'))).toEqual({ command: 'rename' })
    expect(listKeymap(key('F2', { ctrlKey: true }))).toBeNull()
    expect(listKeymap(key('F2', { shiftKey: true }))).toBeNull()
  })

  it('writes the shortcut hints as the platform does', () => {
    expect(shortcutLabel('C', 'MacIntel')).toBe('⌘C')
    expect(shortcutLabel('C', 'iPhone')).toBe('⌘C')
    expect(shortcutLabel('C', 'Win32')).toBe('Ctrl+C')
    expect(shortcutLabel('C', 'Linux x86_64')).toBe('Ctrl+C')
  })

  it('passes printable keys to type-to-find and ignores keys while composing', () => {
    expect(listKeymap(key('u'))).toEqual({ type: 'u' })
    expect(listKeymap(key('x', { ctrlKey: true }))).toBeNull()
    expect(listKeymap(key('ArrowDown', { isComposing: true }))).toBeNull()
    expect(listKeymap(key('Tab'))).toBeNull()
  })
})

describe('type-to-find', () => {
  const names = ['Arch', 'debian', 'Deepin', 'Ubuntu']
  it('finds the next name with the prefix, wrapping around', () => {
    expect(findByPrefix(names, 'd', -1)).toBe(1)
    expect(findByPrefix(names, 'd', 1)).toBe(2)
    expect(findByPrefix(names, 'd', 2)).toBe(1)
    expect(findByPrefix(names, 'dee', 0)).toBe(2)
    expect(findByPrefix(names, 'x', 0)).toBeNull()
  })

  it('builds words from quick keys and starts over after a pause', () => {
    let now = 0
    const type = createTypeahead(800, () => now)
    expect(type('d')).toBe('d')
    now = 100
    expect(type('e')).toBe('de')
    now = 2000
    expect(type('u')).toBe('u')
    now = 2100
    expect(type('u')).toBe('u') // the same letter again cycles
  })
})
