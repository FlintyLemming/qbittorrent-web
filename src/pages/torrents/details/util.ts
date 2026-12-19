import { t } from '~/i18n'
import { copyText } from '~/lib/copytext'
import { sync } from '~/state/sync'
import { toast } from '~/ui/Toast'

/** An answer to a request that was cancelled (the hash changed, the tab closed): not an error to show. */
export const isAbort = (e: unknown): boolean => e instanceof DOMException && e.name === 'AbortError'

/** How often a visible tab refreshes: the server's own refresh interval, kept within 1–10 s. */
export function refreshEvery(): number {
  const ms = sync.server.refresh_interval
  return Math.min(10_000, Math.max(1_000, ms > 0 ? ms : 1_500))
}

/** A count the API reports as -1 when it does not know it. */
export const count = (n: number | undefined): string => (n === undefined || n < 0 || !Number.isFinite(n) ? '—' : String(n))

/**
 * Whether a tab of `hash` should poll now: not while the server is unreachable (the main sync notices when it is back),
 * nor once the torrent is gone from the live list.
 */
export const pollable = (hash: () => string) => (): boolean => !sync.offline && (!sync.ready || !!sync.torrents[hash()])

/** Copies `text`, saying how it went. */
export async function copyAndTell(text: string): Promise<void> {
  if (await copyText(text)) toast.success(t('common.copied'))
  else toast.error(t('common.copy_failed'))
}
