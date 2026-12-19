import { cleanup, fireEvent, render, screen, waitFor } from '@solidjs/testing-library'
import { createSignal } from 'solid-js'
import { afterEach, describe, expect, it, vi } from 'vitest'

const m = vi.hoisted(() => ({
  listing: vi.fn(async (_dir: string, _mode?: string): Promise<string[]> => ['/data/Movies', '/data/music', '/data/tv']),
  modern: true,
}))
vi.mock('~/api/app', () => ({ directoryContent: m.listing }))
vi.mock('~/api/version', async (orig) => ({ ...(await orig<object>()), apiAtLeast: () => m.modern }))

import { PathInput } from '~/ui/PathInput'

function setup(initial = '', suggestions: string[] = []) {
  const [value, setValue] = createSignal(initial)
  const onKey = vi.fn()
  render(() => (
    <div onKeyDown={onKey}>
      <PathInput aria-label="路径" value={value()} onInput={setValue} suggestions={suggestions} />
    </div>
  ))
  const input = screen.getByRole('combobox', { name: '路径' }) as HTMLInputElement
  input.focus()
  return { input, value, onKey }
}

afterEach(() => {
  cleanup()
  document.body.innerHTML = ''
  vi.clearAllMocks()
  m.modern = true
})

describe('PathInput', () => {
  it("lists the server's folders matching what is typed, and Enter takes one and goes a level down", async () => {
    const { input, value, onKey } = setup()
    fireEvent.input(input, { target: { value: '/data/m' } })
    const options = await screen.findAllByRole('option')
    expect(options.map((o) => o.textContent)).toEqual(['/data/Movies/', '/data/music/'])
    expect(m.listing).toHaveBeenCalledWith('/data/', 'dirs')
    expect(input.getAttribute('aria-expanded')).toBe('true')
    fireEvent.keyDown(input, { key: 'ArrowDown' })
    expect(input.getAttribute('aria-activedescendant')).toBe(options[0]!.id)
    fireEvent.keyDown(input, { key: 'Enter' })
    expect(value()).toBe('/data/Movies/')
    // The dialog does not see that Enter (it would take it as OK).
    expect(onKey.mock.calls.map(([e]) => (e as KeyboardEvent).key)).not.toContain('Enter')
    await waitFor(() => expect(m.listing).toHaveBeenCalledWith('/data/Movies/', 'dirs'))
  })

  it('closes on Escape without letting the dialog close', async () => {
    const { input, onKey } = setup()
    fireEvent.input(input, { target: { value: '/data/' } })
    await screen.findAllByRole('option')
    fireEvent.keyDown(input, { key: 'Escape' })
    expect(screen.queryByRole('listbox')).toBeNull()
    expect(onKey).not.toHaveBeenCalled()
    // With the list closed, Escape is the dialog's again.
    fireEvent.keyDown(input, { key: 'Escape' })
    expect(onKey).toHaveBeenCalledTimes(1)
  })

  it('offers only its own suggestions on servers that cannot list folders', async () => {
    m.modern = false
    const { input } = setup('', ['/dl', '/mnt/media'])
    fireEvent.input(input, { target: { value: '/m' } })
    const options = await screen.findAllByRole('option')
    expect(options.map((o) => o.textContent)).toEqual(['/mnt/media'])
    expect(m.listing).not.toHaveBeenCalled()
  })

  it('stays quiet when the folder cannot be listed', async () => {
    m.listing.mockRejectedValueOnce(new Error('404'))
    const { input } = setup()
    fireEvent.input(input, { target: { value: '/nowhere/x' } })
    await waitFor(() => expect(m.listing).toHaveBeenCalled())
    await new Promise((r) => setTimeout(r, 20))
    expect(screen.queryByRole('listbox')).toBeNull()
  })
})
