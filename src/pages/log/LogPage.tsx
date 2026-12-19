import { createEffect, createMemo, Match, onCleanup, Switch, type ParentProps } from 'solid-js'
import * as api from '~/api'
import type { LogEntry, PeerLogEntry } from '~/api/types'
import { t } from '~/i18n'
import { navigate } from '~/state/router'
import { Tabs, type TabItem } from '~/ui/Tabs'
import { mainEntry, peerEntry } from './entries'
import { createLogFeed } from './feed'
import { MainLogView } from './MainLogView'
import { PeerLogView } from './PeerLogView'
import { StatsView } from './StatsView'
import { viewOf, type LogViewName } from './views'

const panelId = (v: LogViewName): string => `lg-panel-${v}`

/**
 * 日志 (#/log/<view>): the general log, the blocked IPs and the statistics, as tabs. Both logs live here, so switching
 * tabs keeps what was fetched; only the log on screen polls, and it picks up from its last id when it comes back.
 */
export default function LogPage(props: { sub: string }) {
  const view = createMemo(() => viewOf(props.sub))
  const main = createLogFeed<LogEntry>('main', (id) => api.log.mainLog(id), { normalize: mainEntry })
  const peers = createLogFeed<PeerLogEntry>('peers', (id) => api.log.peerLog(id), { normalize: peerEntry })

  createEffect(() => {
    const v = view()
    const feed = v === 'main' ? main : v === 'peers' ? peers : null
    if (feed) onCleanup(feed.start())
  })

  const tabs = createMemo((): TabItem<LogViewName>[] => [
    { value: 'main', label: t('log.view_main'), icon: 'log', panel: panelId('main') },
    { value: 'peers', label: t('log.view_peers'), icon: 'lock', panel: panelId('peers') },
    { value: 'stats', label: t('log.view_stats'), icon: 'gauge', panel: panelId('stats') },
  ])

  /** The view's tab panel: the id its tab's aria-controls names, and the tab's name. */
  const Panel = (p: ParentProps<{ view: LogViewName }>) => (
    <div class="lg-panel" role="tabpanel" id={panelId(p.view)} aria-label={tabs().find((x) => x.value === p.view)?.label}>
      {p.children}
    </div>
  )

  return (
    <div class="lg">
      <Tabs<LogViewName> class="lg-tabs" label={t('log.tabs')} value={view()} items={tabs()} onChange={(v) => navigate(`/log/${v}`)} />
      <Switch>
        <Match when={view() === 'main'}>
          <Panel view="main">
            <MainLogView feed={main} />
          </Panel>
        </Match>
        <Match when={view() === 'peers'}>
          <Panel view="peers">
            <PeerLogView feed={peers} />
          </Panel>
        </Match>
        <Match when={view() === 'stats'}>
          <Panel view="stats">
            <StatsView />
          </Panel>
        </Match>
      </Switch>
    </div>
  )
}
