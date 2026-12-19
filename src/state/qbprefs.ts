import { createSignal } from 'solid-js'
import * as appApi from '~/api/app'
import type { Preferences } from '~/api/types'

/**
 * The server's preferences (app/preferences), loaded once after sign-in and shared: the add dialog reads its defaults
 * here, the settings pages edit them. `savePrefs` sends only the changed keys and updates the copy.
 */
const [prefs, setPrefs] = createSignal<Preferences | null>(null)
export { prefs as qbPrefs }

let loading: Promise<Preferences> | null = null
let seq = 0

/**
 * The preferences, fetched once and shared. `force` always starts a new request (a request already under way may have
 * left before a save); when several overlap, only the one started last updates the copy.
 */
export function loadQbPrefs(force = false): Promise<Preferences> {
  if (!force && prefs()) return Promise.resolve(prefs()!)
  if (!force && loading) return loading
  const id = ++seq
  const p = appApi.preferences().then((v) => {
    if (id === seq) setPrefs(v)
    return v
  })
  loading = p
  void p.finally(() => {
    if (loading === p) loading = null
  }).catch(() => {})
  return p
}

export async function saveQbPrefs(changed: Preferences): Promise<void> {
  if (Object.keys(changed).length === 0) return
  await appApi.setPreferences(changed)
  setPrefs((p) => ({ ...(p ?? {}), ...changed }))
}

/** A typed read with a fallback: pref('save_path', ''). */
export function pref<T>(key: string, fallback: T): T {
  const v = prefs()?.[key]
  return v === undefined || v === null ? fallback : (v as T)
}
