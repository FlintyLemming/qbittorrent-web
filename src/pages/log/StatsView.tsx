import { createMemo, For, Show } from 'solid-js'
import { locale, t } from '~/i18n'
import { sync } from '~/state/sync'
import { InfoBar, Spinner } from '~/ui/Feedback'
import { statGroups } from './stats'

/**
 * 统计: qBittorrent's Statistics dialog as cards of figures. They come with sync/maindata, which the app polls all the
 * time, so this view asks the server for nothing of its own.
 */
export function StatsView() {
  const groups = createMemo(() => {
    const loc = locale()
    return statGroups(sync.server, {
      count: (n) => n.toLocaleString(loc),
      ms: (n) => t('log.stats_ms', { n: n.toLocaleString(loc) }),
    })
  })

  return (
    <div class="mg-scroll lg-stats">
      <div class="mg-form">
        <Show when={sync.offline}>
          <div class="lg-stats-note">
            <InfoBar role="status">{t('log.stats_offline')}</InfoBar>
          </div>
        </Show>
        <Show
          when={sync.ready}
          fallback={
            <div class="lg-stats-wait">
              <Spinner delay={0} />
              <span>{t('log.stats_loading')}</span>
            </div>
          }
        >
          <div class="lg-cards">
            <For each={groups()}>
              {(g) => (
                <section class="mg-card" aria-labelledby={`lg-stats-${g.id}`}>
                  <h2 class="mg-card-title" id={`lg-stats-${g.id}`}>
                    {t(g.title)}
                  </h2>
                  <dl class="lg-kv">
                    <For each={g.items}>
                      {(it) => (
                        <div class="lg-kv-row">
                          <dt>{t(it.label)}</dt>
                          <dd>{it.value}</dd>
                        </div>
                      )}
                    </For>
                  </dl>
                </section>
              )}
            </For>
          </div>
        </Show>
      </div>
    </div>
  )
}
