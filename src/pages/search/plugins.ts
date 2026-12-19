/**
 * The server's search plugins, shared by both views (the search bar's plugin and category choices, the plugin table),
 * and the changes made to them. Installs and updates run in the background on the server and answer at once, so the
 * list is watched for a while afterwards and the outcome told in a toast.
 */
import { createSignal } from 'solid-js'
import * as api from '~/api'
import type { SearchPlugin } from '~/api/types'
import { t } from '~/i18n'
import { errorText, reportError } from '~/lib/errors'
import { toast } from '~/ui/Toast'
import { pluginDiff, pluginSignature } from './options'

export type LoadState = 'idle' | 'loading' | 'ready' | 'error'
export type Pending = 'install' | 'update' | null

const [plugins, setPlugins] = createSignal<SearchPlugin[]>([])
const [loadState, setLoadState] = createSignal<LoadState>('idle')
const [loadError, setLoadError] = createSignal('')
const [inflight, setInflight] = createSignal(0)
const refreshing = () => inflight() > 0
const [pending, setPending] = createSignal<Pending>(null)
export { plugins, loadState as pluginsState, loadError as pluginsError, refreshing as pluginsRefreshing, pending as pluginsPending }

let seq = 0

/**
 * Reads the list. A refresh keeps the shown list while it runs; resolves false on failure (the state says why, and with
 * `report` an error toast too: a refresh the user asked for).
 */
export async function loadPlugins(o: { report?: boolean } = {}): Promise<boolean> {
  const my = ++seq
  if (loadState() !== 'ready') setLoadState('loading')
  setInflight((n) => n + 1)
  try {
    const list = await api.search.plugins()
    if (my !== seq) return true
    setPlugins(Array.isArray(list) ? list : [])
    setLoadError('')
    setLoadState('ready')
    return true
  } catch (e) {
    if (my !== seq) return false
    setLoadError(errorText(e))
    if (loadState() !== 'ready') setLoadState('error')
    if (o.report) reportError(e)
    return false
  } finally {
    setInflight((n) => n - 1)
  }
}

/** Switches plugins on or off, shown at once and put back if the server refuses. */
export async function setPluginsEnabled(names: readonly string[], enable: boolean): Promise<void> {
  if (names.length === 0) return
  const set = new Set(names)
  const flip = (to: (p: SearchPlugin) => boolean) => setPlugins((l) => l.map((p) => (set.has(p.name) ? { ...p, enabled: to(p) } : p)))
  const was = new Map(plugins().map((p) => [p.name, p.enabled]))
  seq++ // a list already on its way was read before this switch: it must not put the old state back on screen
  flip(() => enable)
  try {
    await api.search.enablePlugin([...names], enable)
  } catch (e) {
    flip((p) => was.get(p.name) ?? p.enabled)
    throw e
  }
  void loadPlugins() // the server's own list, now that it has the switch
}

export async function uninstallPlugins(names: readonly string[]): Promise<void> {
  if (names.length === 0) return
  await api.search.uninstallPlugin([...names])
  await loadPlugins()
}

const WATCH_MS = 1500
const WATCH_TRIES = 12
const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms))

/**
 * Polls the list after an install or update until it changes and then holds still, or for about 18 s. `enough` ends it
 * early (every source of an install has arrived).
 */
async function watch(kind: Exclude<Pending, null>, enough: (before: SearchPlugin[], now: SearchPlugin[]) => boolean): Promise<void> {
  const before = plugins()
  setPending(kind)
  let last = pluginSignature(before)
  let changed = false
  let still = 0
  try {
    for (let i = 0; i < WATCH_TRIES; i++) {
      await sleep(WATCH_MS)
      const now = await api.search.plugins().catch(() => null)
      if (!now) continue
      seq++
      setPlugins(now)
      setLoadState('ready')
      const sig = pluginSignature(now)
      if (sig !== last) {
        changed = true
        still = 0
        last = sig
      } else if (changed && ++still >= 2) break
      if (changed && enough(before, now)) break
    }
  } finally {
    setPending(null)
  }
  const d = pluginDiff(before, plugins())
  const n = d.added.length + d.updated.length
  if (kind === 'install') {
    if (n > 0) toast.success(t('search.installed_n', { n }))
    else toast.info(t('search.install_nochange'))
  } else if (d.updated.length > 0) toast.success(t('search.updated_n', { n: d.updated.length }))
  else toast.info(t('search.update_none'))
}

/** Asks the server to install plugins from links or server paths; the outcome is toasted once the list shows it. */
export async function installPlugins(sources: readonly string[]): Promise<void> {
  if (sources.length === 0 || pending()) return
  await api.search.installPlugin([...sources])
  void watch('install', (before, now) => {
    const d = pluginDiff(before, now)
    return d.added.length + d.updated.length >= sources.length
  })
}

/** Asks the server to update every plugin that has a newer version. */
export async function updatePlugins(): Promise<void> {
  if (pending()) return
  await api.search.updatePlugins()
  void watch('update', () => false)
}
