import { Match, Switch } from 'solid-js'
import { t } from '~/i18n'
import { loadQbPrefs } from '~/state/qbprefs'
import { navigateGuarded } from '~/state/router'
import { Tabs } from '~/ui/Tabs'
import { FeedsView } from './FeedsView'
import { ProcessingBar } from './ProcessingBar'
import { RulesView } from './RulesView'

type View = 'feeds' | 'rules'

/** RSS (#/rss and #/rss/rules): the feed reader and qBittorrent's auto-download rules. */
export default function RssPage(props: { sub: string }) {
  const view = (): View => (props.sub.split('/')[0] === 'rules' ? 'rules' : 'feeds')
  // The InfoBar needs rss_processing_enabled / rss_auto_downloading_enabled; the shell usually has them already.
  void loadQbPrefs().catch(() => {})
  return (
    <div class="rs">
      <Tabs<View>
        class="rs-tabs"
        label={t('rss.views')}
        value={view()}
        items={[
          { value: 'feeds', label: t('rss.tab_feeds'), icon: 'rss' },
          { value: 'rules', label: t('rss.tab_rules'), icon: 'filter' },
        ]}
        onChange={(v) => void navigateGuarded(v === 'rules' ? '/rss/rules' : '/rss')}
      />
      <ProcessingBar view={view()} />
      <Switch>
        <Match when={view() === 'rules'}>
          <RulesView />
        </Match>
        <Match when={view() === 'feeds'}>
          <FeedsView />
        </Match>
      </Switch>
    </div>
  )
}
