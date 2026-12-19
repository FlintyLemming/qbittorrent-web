import { ApiError, post } from './http'

export type LoginResult = 'ok' | 'fails' | 'banned'

/**
 * auth/login sets the session cookie. How it answers changed with Web API 2.14 (qBittorrent 5.1+):
 * - before: 200 "Ok." when signed in, 200 "Fails." for a wrong name or password;
 * - since: an empty 200/204 when signed in, 401 for a wrong name or password.
 * A banned IP is a 403 in both. So any success that is not "Fails." signs in.
 */
export async function login(username: string, password: string): Promise<LoginResult> {
  try {
    const text = await post('auth/login', { username, password })
    return text.trim() === 'Fails.' ? 'fails' : 'ok'
  } catch (e) {
    if (e instanceof ApiError) {
      if (e.status === 403) return 'banned'
      if (e.status === 401) return 'fails'
    }
    throw e
  }
}

export async function logout(): Promise<void> {
  await post('auth/logout')
}
