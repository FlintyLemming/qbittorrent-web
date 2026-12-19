import { createMemo, For, Match, Show, Switch } from 'solid-js'
import { t } from '~/i18n'
import { IconButton } from '~/ui/Button'

export type PreviewStatus = 'idle' | 'loading' | 'ready' | 'error'

export interface RulePreviewProps {
  status: PreviewStatus
  /** Feed name → titles of the articles the saved rule matches (rss/matchingArticles). */
  data: Record<string, string[]> | null
  error: string
  /** The form has unsaved edits: the list is still the saved rule's. */
  dirty: boolean
  onRefresh: () => void
}

/** The articles the rule matches now, grouped by feed (qBittorrent's "匹配 RSS 文章" list). */
export function RulePreview(props: RulePreviewProps) {
  const groups = createMemo(() =>
    Object.entries(props.data ?? {})
      .filter(([, titles]) => titles.length > 0)
      .sort(([a], [b]) => a.localeCompare(b, undefined, { numeric: true })),
  )
  const total = () => groups().reduce((n, [, titles]) => n + titles.length, 0)

  return (
    <div class="rs-prev-box">
      <div class="rs-prev-head">
        <span class="rs-prev-title">{t('rss.preview')}</span>
        <Show when={props.status === 'ready' || (props.status === 'loading' && props.data)}>
          <span class="rs-prev-n">{total()}</span>
        </Show>
        <span class="sp" />
        <Show when={props.status === 'loading'}>
          <span class="spinner rs-spin" role="status" aria-label={t('common.loading')} />
        </Show>
        <IconButton icon="refresh" variant="ghost" label={t('rss.preview_refresh')} disabled={props.status === 'loading'} onClick={() => props.onRefresh()} />
      </div>
      <Show when={props.dirty}>
        <p class="rs-prev-note">{t('rss.preview_saved_only')}</p>
      </Show>
      <div class="rs-prev-body">
        <Switch>
          <Match when={props.status === 'error'}>
            <p class="rs-prev-msg rs-prev-err" role="alert">{props.error}</p>
          </Match>
          <Match when={props.data && groups().length === 0}>
            <p class="rs-prev-msg">{t('rss.preview_none')}</p>
          </Match>
          <Match when={props.data}>
            <For each={groups()}>
              {([feed, titles]) => (
                <section class="rs-prev-group">
                  <h4 class="rs-prev-feed">
                    <span class="tn">{feed}</span>
                    <span class="rs-prev-n">{titles.length}</span>
                  </h4>
                  <ul class="rs-prev-list">
                    <For each={titles}>{(title) => <li title={title}>{title}</li>}</For>
                  </ul>
                </section>
              )}
            </For>
          </Match>
        </Switch>
      </div>
    </div>
  )
}
