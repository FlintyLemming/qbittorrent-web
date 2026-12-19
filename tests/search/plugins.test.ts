import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ApiError } from '~/api/http'
import type { SearchPlugin } from '~/api/types'

const search = vi.hoisted(() => ({
  plugins: vi.fn(),
  enablePlugin: vi.fn(),
  installPlugin: vi.fn(),
  uninstallPlugin: vi.fn(),
  updatePlugins: vi.fn(),
}))
const toast = vi.hoisted(() => ({ info: vi.fn(), success: vi.fn(), error: vi.fn() }))
vi.mock('~/api', () => ({ search }))
vi.mock('~/ui/Toast', () => ({ toast }))

const { installPlugins, loadPlugins, plugins, pluginsPending, setPluginsEnabled, updatePlugins } = await import('~/pages/search/plugins')

const plugin = (name: string, o: Partial<SearchPlugin> = {}): SearchPlugin => ({
  enabled: true,
  fullName: name.toUpperCase(),
  name,
  supportedCategories: [{ id: 'all', name: 'All categories' }],
  url: `https://${name}.example`,
  version: '1.0',
  ...o,
})

/** A promise and the function that settles it. */
function deferred<T>() {
  let resolve!: (v: T) => void
  const promise = new Promise<T>((r) => (resolve = r))
  return { promise, resolve }
}

beforeEach(async () => {
  vi.resetAllMocks()
  search.plugins.mockResolvedValue([plugin('a')])
  await loadPlugins()
})
afterEach(() => vi.useRealTimers())

describe('switching plugins on and off', () => {
  it('shows the switch at once, and a list read before it does not undo it on screen', async () => {
    const stale = deferred<SearchPlugin[]>()
    search.plugins.mockReturnValueOnce(stale.promise)
    const reading = loadPlugins()
    const sent = deferred<string>()
    search.enablePlugin.mockReturnValue(sent.promise)
    search.plugins.mockResolvedValue([plugin('a', { enabled: false })])
    const switching = setPluginsEnabled(['a'], false)
    expect(plugins()[0]!.enabled).toBe(false)
    stale.resolve([plugin('a')]) // read before the switch reached the server
    await reading
    expect(plugins()[0]!.enabled).toBe(false)
    sent.resolve('')
    await switching
    expect(search.enablePlugin).toHaveBeenCalledWith(['a'], false)
    await vi.waitFor(() => expect(search.plugins).toHaveBeenCalledTimes(3))
    expect(plugins()[0]!.enabled).toBe(false)
  })

  it('puts the switch back when the server refuses', async () => {
    search.enablePlugin.mockRejectedValue(new ApiError(500, 'nope'))
    await expect(setPluginsEnabled(['a'], false)).rejects.toThrow('nope')
    expect(plugins()[0]!.enabled).toBe(true)
  })
})

describe('installs and updates (the server answers at once and works in the background)', () => {
  it('watches the list until every source has arrived, then says so', async () => {
    vi.useFakeTimers()
    search.installPlugin.mockResolvedValue('')
    search.plugins.mockResolvedValueOnce([plugin('a')]).mockResolvedValue([plugin('a'), plugin('b')])
    await installPlugins(['https://x.example/b.py'])
    expect(search.installPlugin).toHaveBeenCalledWith(['https://x.example/b.py'])
    expect(pluginsPending()).toBe('install')
    await vi.advanceTimersByTimeAsync(1500)
    expect(plugins().map((p) => p.name)).toEqual(['a'])
    await vi.advanceTimersByTimeAsync(1500)
    expect(plugins().map((p) => p.name)).toEqual(['a', 'b'])
    expect(pluginsPending()).toBeNull()
    expect(toast.success).toHaveBeenCalledWith('已安装 1 个插件')
  })

  it('tells when an update found nothing, and refuses a second run while one is watched', async () => {
    vi.useFakeTimers()
    search.updatePlugins.mockResolvedValue('')
    await updatePlugins()
    await updatePlugins()
    expect(search.updatePlugins).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(1500 * 12)
    expect(pluginsPending()).toBeNull()
    expect(toast.info).toHaveBeenCalledWith('没有发现插件更新')
  })

  it('passes a refused install on (409: no Python) without watching', async () => {
    search.installPlugin.mockRejectedValue(new ApiError(409, 'Python must be installed to use the Search Engine.'))
    await expect(installPlugins(['https://x.example/b.py'])).rejects.toMatchObject({ status: 409 })
    expect(pluginsPending()).toBeNull()
  })
})
