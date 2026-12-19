import { Show } from 'solid-js'
import type { ApiError } from '~/api/http'
import { locale, t } from '~/i18n'
import { errorText } from '~/lib/errors'
import { Counted } from '~/ui/Feedback'
import { MAX_ROWS } from './buffer'
import { POLL_MS } from './feed'

/** The status bar under a log table: counts on the left, the polling state (or its failure) on the right. */
export function LogStatus(props: { total: number; shown: number; filtered: boolean; selected: number; error: ApiError | null }) {
  return (
    <div class="stat lg-stat">
      <Counted k="log.total" values={{ n: props.total }} />
      <Show when={props.filtered}>
        <Counted k="log.shown" values={{ n: props.shown }} />
      </Show>
      <Show when={props.selected > 0}>
        <Counted k="log.selected" values={{ n: props.selected }} />
      </Show>
      <Show when={props.total >= MAX_ROWS}>
        <span class="lg-cap">{t('log.capped', { n: MAX_ROWS.toLocaleString(locale()) })}</span>
      </Show>
      <span class="stat-sp" />
      <Show when={props.error} fallback={<span class="lg-auto">{t('log.auto_refresh', { n: POLL_MS / 1000 })}</span>}>
        {(e) => {
          const text = () => t('log.refresh_failed', { msg: errorText(e()) })
          return (
            <span class="lg-stat-err" title={text()}>
              {text()}
            </span>
          )
        }}
      </Show>
    </div>
  )
}
