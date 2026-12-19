import { createSignal } from 'solid-js'
import { ApiError } from '~/api/http'
import { apiAtLeast } from '~/api/version'
import { t } from '~/i18n'

/**
 * torrents/addWebSeeds, editWebSeed and removeWebSeeds came with qBittorrent 5.1 (Web API 2.11.3); 4.6 and 5.0 only
 * list web seeds (torrents/webseeds).
 */
export const WEBSEED_EDIT_API = '2.11.3'

/**
 * A server that reports a new enough API but still answers the endpoints 404 (a fork, a stripped build): remembered for
 * the session, and the editing buttons go.
 */
const [unsupported, setUnsupported] = createSignal(false)

/** Whether this server can add, edit and remove web seeds. */
export const canEditWebSeeds = (): boolean => apiAtLeast(WEBSEED_EDIT_API) && !unsupported()

/** Forgets a server's 404 (tests). */
export const resetWebSeedSupport = (): void => void setUnsupported(false)

/**
 * A failed edit: 404 while the torrent is still there means "this version cannot" (a removed torrent answers 404 too,
 * which says nothing about the server); anything else is passed on.
 */
export function webSeedEditError(e: unknown, torrentExists: boolean): never {
  if (e instanceof ApiError && e.status === 404 && torrentExists) {
    setUnsupported(true)
    throw new Error(t('details.ws.unsupported'))
  }
  throw e
}
