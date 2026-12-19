import { Match, onCleanup, onMount, Switch } from 'solid-js'
import { t } from '~/i18n'
import { navigateGuarded } from '~/state/router'
import { Tabs } from '~/ui/Tabs'
import { attach } from './jobs'
import { loadPlugins } from './plugins'
import { PLUGINS_PANEL, PluginsView } from './PluginsView'
import { SEARCH_PANEL, SearchView } from './SearchView'

type View = 'search' | 'plugins'
const PATHS: Record<View, string> = { search: '/search', plugins: '/search/plugins' }

/**
 * 搜索 (#/search and #/search/plugins): the searches with their results, and the server's search plugins, as tabs over
 * the view (the RSS and log pages' layout).
 */
export default function SearchPage(props: { sub: string }) {
  const view = (): View => (props.sub.split('/')[0] === 'plugins' ? 'plugins' : 'search')

  onCleanup(attach()) // running searches are polled while the page is open
  onMount(() => void loadPlugins())

  return (
    <div class="sr">
      <Tabs<View>
        class="sr-views"
        label={t('search.views')}
        value={view()}
        items={[
          { value: 'search', label: t('search.view_search'), icon: 'search', panel: SEARCH_PANEL },
          { value: 'plugins', label: t('search.view_plugins'), icon: 'plug', panel: PLUGINS_PANEL },
        ]}
        onChange={(v) => void navigateGuarded(PATHS[v])}
      />
      <Switch>
        <Match when={view() === 'plugins'}>
          <PluginsView />
        </Match>
        <Match when={view() === 'search'}>
          <SearchView />
        </Match>
      </Switch>
    </div>
  )
}
