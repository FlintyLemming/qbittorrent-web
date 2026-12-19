import { afterEach, describe, expect, it, vi } from 'vitest'
import { closeMenu, openMenu, openSheet, type MenuItem } from '~/ui/Menu'

const menuEl = () => document.querySelector<HTMLElement>('.menu:not(.menu-sub)')!
const subEl = () => document.querySelector<HTMLElement>('.menu-sub')
const key = (k: string) => menuEl().dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true }))
const activeLabel = () => document.getElementById(menuEl().getAttribute('aria-activedescendant') ?? '')?.textContent
const hover = (el: Element) => el.dispatchEvent(new PointerEvent('pointerenter', { pointerType: 'mouse' }))
const button = (label: string) => [...document.querySelectorAll<HTMLElement>('.menu-item')].find((b) => b.textContent === label)!

function items() {
  const picked = vi.fn<(id: string) => void>()
  const list: MenuItem[] = [
    { id: 'start', label: 'Start', onSelect: () => picked('start') },
    {
      id: 'move',
      label: 'Move',
      submenu: [
        { id: '/a', label: '/a', onSelect: () => picked('/a') },
        { id: '/b', label: '/b', onSelect: () => picked('/b') },
        { separator: true },
        { id: 'custom', label: 'Custom…', onSelect: () => picked('custom') },
      ],
    },
    { id: 'stop', label: 'Stop', onSelect: () => picked('stop') },
  ]
  return { list, picked }
}

afterEach(() => {
  closeMenu()
  vi.useRealTimers()
})

describe('submenus', () => {
  it('open with → or Enter, move with the arrows, and close with ←', () => {
    const { list, picked } = items()
    openMenu({ x: 10, y: 10 }, list, { keyboard: true })
    key('ArrowDown')
    expect(activeLabel()).toBe('Move')
    expect(button('Move').getAttribute('aria-haspopup')).toBe('menu')
    expect(button('Move').getAttribute('aria-expanded')).toBe('false')
    key('ArrowRight')
    expect(subEl()).not.toBeNull()
    expect(button('Move').getAttribute('aria-expanded')).toBe('true')
    expect(activeLabel()).toBe('/a')
    key('ArrowUp') // wraps past the separator to the last item
    expect(activeLabel()).toBe('Custom…')
    key('ArrowLeft')
    expect(subEl()).toBeNull()
    expect(activeLabel()).toBe('Move')
    key('Enter')
    key('ArrowDown')
    expect(activeLabel()).toBe('/b')
    key('Enter')
    expect(picked).toHaveBeenCalledWith('/b')
    expect(document.querySelector('.menu')).toBeNull()
  })

  it('open on hover, stay while the pointer crosses into them, and close after it settles elsewhere', () => {
    vi.useFakeTimers()
    const { list, picked } = items()
    openMenu({ x: 10, y: 10 }, list)
    hover(button('Move'))
    expect(subEl()).not.toBeNull()
    hover(button('Stop')) // on the way…
    hover(subEl()!) // …into the submenu: it stays
    vi.advanceTimersByTime(1000)
    expect(subEl()).not.toBeNull()
    hover(button('Stop'))
    vi.advanceTimersByTime(1000)
    expect(subEl()).toBeNull()
    hover(button('Move'))
    button('Move').click() // a click on the open item keeps the menu up
    expect(subEl()).not.toBeNull()
    button('/a').click()
    expect(picked).toHaveBeenCalledWith('/a')
    expect(document.querySelector('.menu')).toBeNull()
  })

  it('open as a sheet of their own on a sheet', () => {
    const { list, picked } = items()
    openSheet(list, 'Torrent')
    expect(button('Move').getAttribute('aria-expanded')).toBeNull()
    button('Move').click()
    expect(menuEl().getAttribute('aria-label')).toBe('Move')
    expect([...document.querySelectorAll('.menu-item')].map((b) => b.textContent)).toEqual(['/a', '/b', 'Custom…'])
    button('Custom…').click()
    expect(picked).toHaveBeenCalledWith('custom')
  })
})
