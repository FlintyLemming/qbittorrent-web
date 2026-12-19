import { ApiError, post } from './http'

export type LoginResult = 'ok' | 'fails' | 'banned'

/** auth/login: "Ok." signs in (sets the SID cookie), "Fails." is a wrong name or password, 403 a banned IP. */
export async function login(username: string, password: string): Promise<LoginResult> {
  try {
    const text = await post('auth/login', { username, password })
    return text.trim() === 'Ok.' ? 'ok' : 'fails'
  } catch (e) {
    if (e instanceof ApiError && e.status === 403) return 'banned'
    throw e
  }
}

export async function logout(): Promise<void> {
  await post('auth/logout')
}
