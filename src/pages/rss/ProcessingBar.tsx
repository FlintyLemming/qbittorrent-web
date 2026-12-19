import { createMemo, createSignal, Show } from 'solid-js'
import type { Preferences } from '~/api/types'
import { t } from '~/i18n'
import { reportError } from '~/lib/errors'
import { qbPrefs, saveQbPrefs } from '~/state/qbprefs'
import { Button } from '~/ui/Button'
import { InfoBar } from '~/ui/Feedback'
import { toast } from '~/ui/Toast'

/**
 * With RSS processing off qBittorrent neither refreshes feeds nor runs the rules; with auto-downloading off it refreshes
 * but downloads nothing. Either says so, with a button that turns it on. Shown only once the preferences are known.
 */
export function ProcessingBar(props: { view: 'feeds' | 'rules' }) {
  const [busy, setBusy] = createSignal(false)
  const changes = createMemo<Preferences | null>(() => {
    const p = qbPrefs()
    if (!p) return null
    const out: Preferences = {}
    if (p.rss_processing_enabled === false) out.rss_processing_enabled = true
    if (props.view === 'rules' && p.rss_auto_downloading_enabled === false) out.rss_auto_downloading_enabled = true
    return Object.keys(out).length ? out : null
  })
  const message = () => {
    const c = changes()
    if (!c) return ''
    if ('rss_processing_enabled' in c) return props.view === 'rules' && 'rss_auto_downloading_enabled' in c ? t('rss.off_both') : t('rss.off_processing')
    return t('rss.off_auto')
  }
  const enable = async () => {
    const c = changes()
    if (!c || busy()) return
    setBusy(true)
    try {
      await saveQbPrefs(c)
      toast.success(t('rss.on_done'))
    } catch (e) {
      reportError(e)
    } finally {
      setBusy(false)
    }
  }
  return (
    <Show when={changes()}>
      <div class="rs-off">
        <InfoBar
          role="status"
          actions={
            <Button variant="primary" class="rs-off-btn" disabled={busy()} onClick={() => void enable()}>
              {t('rss.turn_on')}
            </Button>
          }
        >
          {message()}
        </InfoBar>
      </div>
    </Show>
  )
}
