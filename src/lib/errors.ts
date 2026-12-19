import { ApiError } from '~/api/http'
import { t } from '~/i18n'
import { toast } from '~/ui/Toast'

/**
 * What went wrong, for a person: "cannot reach qBittorrent", the server's own short message (qBittorrent explains its
 * 4xx refusals in a line of text), or the HTTP status. A proxy's HTML page, a long or multi-line body, a 5xx reason
 * phrase or a bare status line say nothing useful and become "request failed (HTTP n)".
 */
export function errorText(e: unknown, badReply: string = t('common.bad_reply')): string {
  if (e instanceof ApiError) {
    if (e.status === 0) return t('common.network_error')
    if (e.message === 'bad_json') return badReply
    const msg = e.message.trim()
    const plain = msg && !/^HTTP \d+$/.test(msg) && !msg.startsWith('<') && msg.length <= 200 && !msg.includes('\n')
    return e.status < 500 && plain ? msg : t('common.http_error', { status: e.status })
  }
  return e instanceof Error ? e.message : String(e)
}

/**
 * A failed action as an error toast. A 403 says nothing: the session has ended and the sign-in page is already taking
 * over (src/state/session.ts).
 */
export function reportError(e: unknown): void {
  if (e instanceof ApiError && e.status === 403) return
  toast.error(t('common.failed', { msg: errorText(e) }))
}
