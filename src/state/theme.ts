import { createSignal } from 'solid-js'
import { readJSON, writeJSON } from '~/lib/storage'

export type ThemeMode = 'system' | 'light' | 'dark'
const KEY = 'qbw.theme'

export function resolveTheme(mode: ThemeMode, prefersDark: boolean): 'light' | 'dark' {
  return mode === 'system' ? (prefersDark ? 'dark' : 'light') : mode
}

const prefersDark = () => typeof matchMedia !== 'undefined' && matchMedia('(prefers-color-scheme: dark)').matches

const saved = readJSON<string>(KEY, 'system')
const initialMode: ThemeMode = saved === 'light' || saved === 'dark' ? saved : 'system'
const [themeMode, setMode] = createSignal<ThemeMode>(initialMode)
const [resolvedTheme, setResolvedTheme] = createSignal<'light' | 'dark'>(resolveTheme(initialMode, prefersDark()))
export { themeMode, resolvedTheme }

function apply(mode: ThemeMode): void {
  const next = resolveTheme(mode, prefersDark())
  setResolvedTheme(next)
  if (typeof document !== 'undefined') document.documentElement.dataset.theme = next
}

export function setThemeMode(m: ThemeMode): void {
  setMode(m)
  writeJSON(KEY, m)
  apply(m)
}

/** Apply the saved mode and follow OS changes while in 'system' mode. */
export function initTheme(): void {
  apply(themeMode())
  if (typeof matchMedia !== 'undefined') {
    matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => {
      if (themeMode() === 'system') apply('system')
    })
  }
}
