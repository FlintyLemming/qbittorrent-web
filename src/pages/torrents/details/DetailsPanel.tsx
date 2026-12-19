import { Match, Show, Switch } from 'solid-js'
import { t } from '~/i18n'
import { persisted } from '~/state/persist'
import { sync } from '~/state/sync'
import { IconButton } from '~/ui/Button'
import { Tabs, type TabItem } from '~/ui/Tabs'
import { ContentTab } from './ContentTab'
import { GeneralTab } from './GeneralTab'
import { PeersTab } from './PeersTab'
import { createActionSlot } from './slot'
import { TrackersTab } from './TrackersTab'
import { WebSeedsTab } from './WebSeedsTab'

export type DetailsTab = 'general' | 'trackers' | 'peers' | 'webseeds' | 'content'
const TABS: readonly DetailsTab[] = ['general', 'trackers', 'peers', 'webseeds', 'content']

/**
 * The details of one torrent (the torrents page's bottom split, or its full-screen drawer on a phone): a header row of
 * tabs, the open tab's buttons and ×, over the open tab. Only the open tab is mounted, so only it polls; it stops on
 * unmount and starts over when `hash` changes.
 */
export function DetailsPanel(props: { hash: string; onClose?: () => void }) {
  const [tab, setTab] = persisted<DetailsTab>('details.tab', 'general', (v) => TABS.includes(v))
  const [actions, slot] = createActionSlot()
  const torrent = () => sync.torrents[props.hash]
  const gone = () => sync.ready && !torrent()

  // One array of items for the panel's life, their labels and counts read live: Tabs keys its buttons by item, so new
  // items on every maindata tick would rebuild the buttons and drop the keyboard focus from the tab strip.
  const tab$ = (value: DetailsTab, count?: () => number | undefined): TabItem<DetailsTab> => ({
    value,
    get label() {
      return t(`details.tab.${value}`)
    },
    get count() {
      return count?.()
    },
  })
  const items: TabItem<DetailsTab>[] = [
    tab$('general'),
    tab$('trackers', () => torrent()?.trackers_count),
    tab$('peers', () => {
      const tor = torrent()
      const peers = tor ? (tor.num_seeds ?? 0) + (tor.num_leechs ?? 0) : 0
      return peers > 0 ? peers : undefined
    }),
    tab$('webseeds'),
    tab$('content'),
  ]

  return (
    <section class="td" aria-label={t('details.label', { name: torrent()?.name ?? props.hash })}>
      <div class="td-head">
        <Tabs value={tab()} items={items} onChange={setTab} label={t('details.tabs')} class="td-tabs" />
        <div class="td-acts" role="group" aria-label={t('details.actions')}>
          {actions()}
        </div>
        <Show when={props.onClose}>
          <IconButton icon="close" variant="ghost" class="td-x" label={t('details.close')} onClick={() => props.onClose?.()} />
        </Show>
      </div>
      <div class="td-body" role="tabpanel" aria-label={items.find((i) => i.value === tab())?.label}>
        <Show
          when={!gone()}
          fallback={
            <div class="empty td-empty">
              <div class="empty-title">{t('details.gone')}</div>
              <div class="empty-hint">{t('details.gone_hint')}</div>
            </div>
          }
        >
          <Switch>
            <Match when={tab() === 'general'}>
              <GeneralTab hash={props.hash} slot={slot} />
            </Match>
            <Match when={tab() === 'trackers'}>
              <TrackersTab hash={props.hash} slot={slot} />
            </Match>
            <Match when={tab() === 'peers'}>
              <PeersTab hash={props.hash} slot={slot} />
            </Match>
            <Match when={tab() === 'webseeds'}>
              <WebSeedsTab hash={props.hash} slot={slot} />
            </Match>
            <Match when={tab() === 'content'}>
              <ContentTab hash={props.hash} slot={slot} />
            </Match>
          </Switch>
        </Show>
      </div>
    </section>
  )
}
