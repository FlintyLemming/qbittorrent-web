import { ApiError } from '~/api/http'
import type { DictKey } from '~/i18n'

/** True for qBittorrent's answer when the job is no longer on the server (deleted, or the server restarted). */
export const isGone = (e: unknown): boolean => e instanceof ApiError && e.status === 404

/**
 * What to do about a 搜索 that failed to start (shown under the server's message, ~/lib/errors errorText). search/start
 * answers 409 for two reasons only: Python is missing, or the session already runs 5 searches (some may run in another
 * browser tab, so this tab's count cannot tell).
 */
export function startHint(e: unknown): DictKey | null {
  if (!(e instanceof ApiError)) return null
  if (/python/i.test(e.message)) return 'search.need_python'
  return e.status === 409 ? 'search.too_many' : null
}
