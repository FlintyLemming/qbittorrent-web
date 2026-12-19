/** The shape of an API endpoint in the mock: a handler plus the method and API versions it exists for. */
import type { Params, Reply } from './http'
import type { UploadedFile } from './multipart'
import type { World } from './state'

export interface Ctx {
  w: World
  p: Params
  files: UploadedFile[]
  /** Milliseconds since the epoch (the mock's clock). */
  now: number
  /** The caller's session id ('' when authentication is bypassed): sync state is kept per session, as in qBittorrent. */
  sid: string
}

export interface Route {
  /** Changes state: POST only (405 otherwise). Readers answer GET and POST alike, as qBittorrent does. */
  post: boolean
  run: (c: Ctx) => Reply
  /** First Web API version that has it. */
  since?: string
  /** First Web API version that no longer has it. */
  until?: string
}

export type Routes = Record<string, Route>

type Gate = Pick<Route, 'since' | 'until'>

export const reader = (run: Route['run'], gate: Gate = {}): Route => ({ post: false, run, ...gate })
export const action = (run: Route['run'], gate: Gate = {}): Route => ({ post: true, run, ...gate })
