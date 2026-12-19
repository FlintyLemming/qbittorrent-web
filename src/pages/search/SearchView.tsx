import { Match, Show, Switch } from 'solid-js'
import { t } from '~/i18n'
import { errorText } from '~/lib/errors'
import { navigate } from '~/state/router'
import { Button } from '~/ui/Button'
import { InfoBar, LoadError, Spinner } from '~/ui/Feedback'
import { Icon } from '~/ui/Icon'
import { startHint } from './errors'
import { activeJob, jobs } from './jobs'
import { JobResults } from './JobResults'
import { JobTabs } from './JobTabs'
import { loadPlugins, plugins, pluginsError, pluginsState } from './plugins'
import { SearchBar } from './SearchBar'
import { setStartError, startError } from './ui'

/** id of this view's tab panel (the page's 搜索 tab controls it). */
export const SEARCH_PANEL = 'sr-view-search'

/** Why 搜索 failed (the server's message), with what to do about it. */
function StartErrorBar(props: { error: unknown }) {
  const hint = () => startHint(props.error)
  return (
    <InfoBar role="alert" onClose={() => setStartError(null)}>
      <div class="sr-err">{t('search.start_failed', { msg: errorText(props.error) })}</div>
      <Show when={hint()}>{(k) => <div class="sr-err-hint">{t(k())}</div>}</Show>
    </InfoBar>
  )
}

/** The page before the first search: what is needed to search, or how to start. */
function Intro() {
  const enabled = () => plugins().filter((p) => p.enabled).length
  const manage = () => (
    <Button variant="primary" icon="plug" onClick={() => navigate('/search/plugins')}>
      {t('search.manage_plugins')}
    </Button>
  )
  return (
    <Switch>
      <Match when={pluginsState() === 'idle' || pluginsState() === 'loading'}>
        <div class="fp-center">
          <Spinner />
        </div>
      </Match>
      <Match when={pluginsState() === 'error'}>
        <LoadError title={t('search.plugins_failed')} message={pluginsError()} onRetry={() => void loadPlugins()} />
      </Match>
      <Match when={plugins().length === 0}>
        <div class="empty">
          <div class="empty-art">
            <Icon name="plug" size={48} />
          </div>
          <div class="empty-title">{t('search.intro_noplugins')}</div>
          <div class="empty-hint">{t('search.intro_noplugins_hint')}</div>
          <div class="empty-acts">{manage()}</div>
        </div>
      </Match>
      <Match when={enabled() === 0}>
        <div class="empty">
          <div class="empty-art">
            <Icon name="plug" size={48} />
          </div>
          <div class="empty-title">{t('search.intro_noenabled')}</div>
          <div class="empty-hint">{t('search.intro_noenabled_hint')}</div>
          <div class="empty-acts">{manage()}</div>
        </div>
      </Match>
      <Match when={true}>
        <div class="empty">
          <div class="empty-art">
            <Icon name="search" size={48} />
          </div>
          <div class="empty-title">{t('search.intro_title')}</div>
          <div class="empty-hint">{t('search.intro_hint', { n: enabled() })}</div>
        </div>
      </Match>
    </Switch>
  )
}

/** #/search: the search bar, a tab per search, and the open tab's results. */
export function SearchView() {
  return (
    <div class="sr-view" id={SEARCH_PANEL} role="tabpanel" aria-label={t('search.view_search')}>
      <SearchBar />
      <Show when={startError()}>{(e) => <StartErrorBar error={e()} />}</Show>
      <Show when={jobs().length > 0} fallback={<Intro />}>
        <JobTabs />
        <Show when={activeJob()} keyed>
          {(job) => <JobResults job={job} />}
        </Show>
      </Show>
    </div>
  )
}
