import { describe, expect, it } from 'vitest'
import { logKeymap, shortcutLabel } from '~/pages/log/keys'

const key = (k: string, o: Partial<{ shiftKey: boolean; ctrlKey: boolean; metaKey: boolean; altKey: boolean; code: string; isComposing: boolean }> = {}) => ({
  key: k,
  code: o.code ?? '',
  shiftKey: !!o.shiftKey,
  ctrlKey: !!o.ctrlKey,
  metaKey: !!o.metaKey,
  altKey: !!o.altKey,
  isComposing: !!o.isComposing,
})

describe('log keymap', () => {
  it('moves the cursor', () => {
    expect(logKeymap(key('ArrowDown'))).toEqual({ action: { t: 'move', delta: 1 } })
    expect(logKeymap(key('ArrowUp', { shiftKey: true }))).toEqual({ action: { t: 'move', delta: -1, extend: true } })
    expect(logKeymap(key('ArrowDown', { ctrlKey: true }))).toEqual({ action: { t: 'move', delta: 1, keep: true } })
    expect(logKeymap(key('PageDown'), 12)).toEqual({ action: { t: 'move', delta: 12 } })
    expect(logKeymap(key('PageUp'), 0)).toEqual({ action: { t: 'move', delta: -1 } })
    expect(logKeymap(key('Home'))).toEqual({ action: { t: 'home' } })
    expect(logKeymap(key('End', { shiftKey: true }))).toEqual({ action: { t: 'end', extend: true } })
    expect(logKeymap(key('End', { metaKey: true }))).toEqual({ action: { t: 'move', delta: Infinity, keep: true } })
  })

  it('selects, clears and copies', () => {
    expect(logKeymap(key(' '))).toEqual({ action: { t: 'space' } })
    expect(logKeymap(key('Escape'))).toEqual({ action: { t: 'clear' } })
    expect(logKeymap(key('a', { ctrlKey: true }))).toEqual({ command: 'selectAll' })
    expect(logKeymap(key('c', { metaKey: true }))).toEqual({ command: 'copy' })
    // A non-Latin layout: the physical key decides.
    expect(logKeymap(key('с', { ctrlKey: true, code: 'KeyC' }))).toEqual({ command: 'copy' })
  })

  it('opens the menu from the keyboard', () => {
    expect(logKeymap(key('ContextMenu'))).toEqual({ command: 'menu' })
    expect(logKeymap(key('F10', { shiftKey: true }))).toEqual({ command: 'menu' })
    expect(logKeymap(key('F10'))).toBeNull()
  })

  it('leaves other keys alone', () => {
    expect(logKeymap(key('x'))).toBeNull()
    expect(logKeymap(key('c'))).toBeNull()
    expect(logKeymap(key('c', { ctrlKey: true, shiftKey: true }))).toBeNull()
    expect(logKeymap(key('ArrowUp', { altKey: true }))).toBeNull()
    expect(logKeymap(key('ArrowDown', { isComposing: true }))).toBeNull()
  })

  it('names shortcuts per platform', () => {
    expect(shortcutLabel('C', 'MacIntel')).toBe('⌘C')
    expect(shortcutLabel('C', 'Win32')).toBe('Ctrl+C')
  })
})
