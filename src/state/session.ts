import { createSignal } from 'solid-js'
import * as appApi from '~/api/app'
import * as authApi from '~/api/auth'
import { ApiError, setForbiddenHandler } from '~/api/http'
import { setApiVersion } from '~/api/version'
import { readJSON, removeKey, writeJSON } from '~/lib/storage'

/**
 * Sign-in state. qBittorrent keeps the session in its SID cookie: app/version answers 200 when signed in (or when the
 * server bypasses authentication for this client) and 403 otherwise.
 */
export type AuthState = 'checking' | 'in' | 'out' | 'error' | 'shutdown'

const [auth, setAuth] = createSignal<AuthState>('checking')
const [bootError, setBootError] = createSignal('')
const [appVersion, setAppVersion] = createSignal('')
const [webapiVersion, setWebapiVersion] = createSignal('')
/** Set when a session that was in ends by itself (expired, signed out elsewhere): the login page says so. */
const [expired, setExpired] = createSignal(false)
const [username, setUsername] = createSignal(readJSON<string>('qbw.user', ''))

export { auth, bootError, appVersion, webapiVersion, expired, username }

async function loadVersions(): Promise<void> {
  const [v, api] = await Promise.all([appApi.appVersion(), appApi.webapiVersion().catch(() => '')])
  setAppVersion(v.trim())
  setWebapiVersion(api.trim())
  if (api) setApiVersion(api)
}

/** First check at start-up: signed in already, or not. */
export async function boot(): Promise<void> {
  setAuth('checking')
  try {
    await loadVersions()
    setAuth('in')
  } catch (e) {
    if (e instanceof ApiError && e.status === 403) setAuth('out')
    else {
      setBootError(e instanceof Error ? e.message : String(e))
      setAuth('error')
    }
  }
}

export async function signIn(user: string, password: string, remember: boolean): Promise<authApi.LoginResult> {
  const r = await authApi.login(user, password)
  if (r !== 'ok') return r
  await loadVersions()
  setUsername(user)
  if (remember) writeJSON('qbw.user', user)
  else removeKey('qbw.user')
  setExpired(false)
  setAuth('in')
  return r
}

export async function signOut(): Promise<void> {
  try {
    await authApi.logout()
  } finally {
    setAuth('out')
  }
}

/** After app/shutdown: nothing answers any more. */
export const markShutdown = (): void => void setAuth('shutdown')

setForbiddenHandler(() => {
  if (auth() === 'in') {
    setExpired(true)
    setAuth('out')
  }
})
