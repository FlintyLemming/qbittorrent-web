import { createSignal } from 'solid-js'

/**
 * Hash routing ("#/settings/downloads"): qBittorrent serves the WebUI's files as they are, with no fallback to
 * index.html for other paths, so the route must live after the '#'.
 */
export type RouteName = 'torrents' | 'settings' | 'log' | 'rss' | 'search'

export interface Route {
  name: RouteName
  /** The rest of the path below the page ("downloads" in "#/settings/downloads"), '' for none. */
  sub: string
  query: URLSearchParams
}

const PAGES: RouteName[] = ['settings', 'log', 'rss', 'search']

export function parseHash(hash: string): Route {
  const raw = hash.replace(/^#/, '')
  const q = raw.indexOf('?')
  const path = (q < 0 ? raw : raw.slice(0, q)).replace(/^\/+|\/+$/g, '')
  const query = new URLSearchParams(q < 0 ? '' : raw.slice(q + 1))
  const [head = '', ...rest] = path.split('/')
  const name = (PAGES as string[]).includes(head) ? (head as RouteName) : 'torrents'
  let sub = ''
  try {
    sub = name === 'torrents' ? '' : rest.map(decodeURIComponent).join('/')
  } catch {
    sub = rest.join('/')
  }
  return { name, sub, query }
}

/** "#/settings/downloads" for '/settings/downloads'. */
export function hrefFor(path: string, query?: Record<string, string | undefined>): string {
  const p = '/' + path.replace(/^\/+/, '')
  const qs = new URLSearchParams()
  for (const [k, v] of Object.entries(query ?? {})) if (v !== undefined) qs.set(k, v)
  const s = qs.toString()
  return '#' + (p === '/' ? '/' : p.split('/').map(encodeURIComponent).join('/')) + (s ? '?' + s : '')
}

const current = () => (typeof location === 'undefined' ? '' : location.hash)
const [route, setRoute] = createSignal<Route>(parseHash(current()), { equals: false })
export { route }

let listening = false
/** The address the app shows (what Back/Forward is measured against). */
let shown = ''
/** The next hashchange is our own undo or a confirmed Back: let it through. */
let passNext = false

/**
 * Back / Forward (and typed addresses) change the hash before anyone can ask. With a leave guard set, put the page's
 * address back, ask, and only then go where the user was heading.
 */
async function onHashChange(): Promise<void> {
  const target = location.hash || '#/'
  const next = parseHash(target)
  if (passNext || !leaveGuard || target === shown) {
    passNext = false
    shown = target
    setRoute(next)
    return
  }
  history.pushState(null, '', shown || '#/')
  if (!(await confirmLeave(next))) return
  passNext = true
  history.back()
}

export function initRouter(): void {
  if (!listening) {
    window.addEventListener('hashchange', () => void onHashChange())
    listening = true
  }
  shown = location.hash || '#/'
  setRoute(parseHash(location.hash))
}

export function navigate(path: string, o: { replace?: boolean; query?: Record<string, string | undefined> } = {}): void {
  const href = hrefFor(path, o.query)
  if (href === (location.hash || '#/')) return
  if (o.replace) history.replaceState(null, '', href)
  else history.pushState(null, '', href)
  shown = href
  setRoute(parseHash(location.hash))
}

/** Asked before the app leaves the current route for `to`; true lets it go. A guard may let moves within its page pass. */
export type LeaveGuard = (to: Route) => Promise<boolean> | boolean
let leaveGuard: LeaveGuard | null = null
let confirming = false

/** A page with unsaved edits (settings) asks before the user leaves it through the app's own links. */
export function setLeaveGuard(fn: LeaveGuard | null): void {
  leaveGuard = fn
}

export async function confirmLeave(to: Route = route()): Promise<boolean> {
  if (!leaveGuard) return true
  if (confirming) return false
  confirming = true
  try {
    return !!(await leaveGuard(to))
  } finally {
    confirming = false
  }
}

export async function navigateGuarded(path: string): Promise<void> {
  const href = hrefFor(path)
  if (href === (location.hash || '#/')) return
  if (leaveGuard && !(await confirmLeave(parseHash(href)))) return
  navigate(path)
}
