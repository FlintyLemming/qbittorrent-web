import { createEffect, createMemo, Match, on, onCleanup, Switch, type JSX } from 'solid-js'
import { t } from '~/i18n'
import { formatSpeed } from '~/lib/format'
import { LoginPage } from '~/pages/login/LoginPage'
import TorrentsPage from '~/pages/torrents/TorrentsPage'
import { lazyPage } from '~/shell/LazyPage'
import { TopBar, type TopBarItem } from '~/shell/TopBar'
import { UserMenu } from '~/shell/UserMenu'
import { loadQbPrefs } from '~/state/qbprefs'
import { route, type RouteName } from '~/state/router'
import { appVersion, auth, boot, bootError } from '~/state/session'
import { startSync, stopSync, sync, torrentList } from '~/state/sync'
import { Button } from '~/ui/Button'
import { InfoBar } from '~/ui/Feedback'

const SettingsPage = lazyPage<{ sub: string }>(() => import('~/pages/settings/SettingsPage'))
const LogPage = lazyPage<{ sub: string }>(() => import('~/pages/log/LogPage'))
const RssPage = lazyPage<{ sub: string }>(() => import('~/pages/rss/RssPage'))
const SearchPage = lazyPage<{ sub: string }>(() => import('~/pages/search/SearchPage'))

function navItems(activeDownloads: number): TopBarItem[] {
  return [
    { id: 'torrents', label: t('nav.torrents'), icon: 'transfer', path: '/', badge: activeDownloads },
    { id: 'rss', label: t('nav.rss'), icon: 'rss', path: '/rss' },
    { id: 'search', label: t('nav.search'), icon: 'search', path: '/search' },
    { id: 'log', label: t('nav.log'), icon: 'log', path: '/log' },
    { id: 'settings', label: t('nav.settings'), icon: 'gear', path: '/settings' },
  ]
}

function Shell(props: { active: RouteName; children: JSX.Element }) {
  /** Torrents moving data down right now: the count on the Torrents tab. */
  const activeDownloads = createMemo(
    () => torrentList().filter((x) => x.state === 'downloading' || x.state === 'forcedDL' || x.state === 'metaDL' || x.state === 'forcedMetaDL').length,
  )
  return (
    <div class="app-shell">
      <TopBar items={navItems(activeDownloads())} active={props.active}>
        <UserMenu />
      </TopBar>
      <main class="app-main">{props.children}</main>
    </div>
  )
}

function Signed() {
  // Live data runs for as long as the user is signed in, whatever page is open (the tab badge and title need it).
  onCleanup(startSync())
  void loadQbPrefs().catch(() => {})

  // "[D: 1.2 MiB/s, U: 300 KiB/s] qBittorrent v5.0.2", as qBittorrent's own WebUI titles its tab.
  createEffect(() => {
    const s = sync.server
    const name = `qBittorrent ${appVersion()}`.trim()
    // While the whole session is paused (5.3+) the title says so instead of the speeds, as qBittorrent's WebUI does.
    if (!sync.ready) document.title = name
    else if (s.session_state === true) document.title = `${t('app.title_paused')} ${name}`
    else document.title = `[D: ${formatSpeed(s.dl_info_speed)}, U: ${formatSpeed(s.up_info_speed)}] ${name}`
  })

  return (
    <Shell active={route().name}>
      <Switch>
        <Match when={route().name === 'settings'}>
          <SettingsPage sub={route().sub} />
        </Match>
        <Match when={route().name === 'log'}>
          <LogPage sub={route().sub} />
        </Match>
        <Match when={route().name === 'rss'}>
          <RssPage sub={route().sub} />
        </Match>
        <Match when={route().name === 'search'}>
          <SearchPage sub={route().sub} />
        </Match>
        <Match when={true}>
          <TorrentsPage />
        </Match>
      </Switch>
    </Shell>
  )
}

export function App() {
  createEffect(on(auth, (a) => {
    if (a !== 'in') stopSync()
    if (a === 'out' || a === 'error') document.title = 'qBittorrent'
  }))

  return (
    <Switch>
      <Match when={auth() === 'error'}>
        <div class="app-error">
          <h1>{t('app.load_failed')}</h1>
          <InfoBar>{bootError()}</InfoBar>
          <Button variant="primary" onClick={() => void boot()}>
            {t('common.retry')}
          </Button>
        </div>
      </Match>
      <Match when={auth() === 'shutdown'}>
        <div class="app-error">
          <h1>{t('app.shutdown_title')}</h1>
          <p class="app-error-hint">{t('app.shutdown_hint')}</p>
        </div>
      </Match>
      <Match when={auth() === 'out'}>
        <LoginPage />
      </Match>
      <Match when={auth() === 'in'}>
        <Signed />
      </Match>
    </Switch>
  )
}
