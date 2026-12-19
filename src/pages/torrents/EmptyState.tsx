import { Match, Switch } from 'solid-js'
import { t } from '~/i18n'
import { Button } from '~/ui/Button'
import { Spinner } from '~/ui/Feedback'

/** A large grey line drawing of a torrent file with a magnet (openlist-web's empty-folder art; colour --off). */
function EmptyArt() {
  return (
    <svg class="empty-art" width="64" height="56" viewBox="0 0 64 56" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round" stroke-linecap="round" aria-hidden="true">
      <path d="M12 4h26l12 12v34a2 2 0 0 1-2 2H12a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2z" />
      <path d="M38 4v12h12" />
      <path d="M22 24v8a8 8 0 0 0 16 0v-8h-5v8a3 3 0 0 1-6 0v-8z" />
      <path d="M22 28h5M33 28h5" />
    </svg>
  )
}

export type EmptyKind = 'loading' | 'none' | 'nomatch'

/** What the table shows instead of rows: connecting, no torrents at all, or nothing passes the filters. */
export function EmptyState(props: { kind: EmptyKind; onAdd: () => void; onClearFilters: () => void }) {
  return (
    <div class="empty tp-empty">
      <Switch>
        <Match when={props.kind === 'loading'}>
          <Spinner />
          <div class="empty-hint">{t('torrents.connecting')}</div>
        </Match>
        <Match when={props.kind === 'none'}>
          <EmptyArt />
          <div class="empty-title">{t('torrents.empty_title')}</div>
          <div class="empty-hint">{t('torrents.empty_hint')}</div>
          <div class="empty-acts">
            <Button variant="primary" icon="plus" onClick={() => props.onAdd()}>
              {t('torrents.empty_add')}
            </Button>
          </div>
        </Match>
        <Match when={props.kind === 'nomatch'}>
          <EmptyArt />
          <div class="empty-title">{t('torrents.nomatch_title')}</div>
          <div class="empty-acts">
            <Button icon="filter" onClick={() => props.onClearFilters()}>
              {t('torrents.clear_filters')}
            </Button>
          </div>
        </Match>
      </Switch>
    </div>
  )
}
