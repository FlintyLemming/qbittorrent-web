import { onCleanup, Show } from 'solid-js'
import { t, type DictKey } from '~/i18n'
import { formatLimit, formatSize, formatSpeed } from '~/lib/format'
import { resumeSession } from '~/api/transfer'
import { reportError } from '~/lib/errors'
import { pref } from '~/state/qbprefs'
import { sync, syncNow } from '~/state/sync'
import { Button, IconButton } from '~/ui/Button'
import { Counted, StatusDot } from '~/ui/Feedback'
import { returnFocus } from '~/ui/focus'
import { Icon } from '~/ui/Icon'
import { fenceTaps } from '~/ui/tapfence'
import { openGlobalLimitDialog, toggleAltSpeed } from './actions'

export interface StatusBarProps {
  /** Rows shown, and torrents in all. */
  shown: number
  total: number
  selected: number
  /** Size of the selected torrents (their wanted part). */
  selectedSize: number
}

/** "Connected" (green) / "firewalled" (amber) / "disconnected" (red), or the poll failing altogether (red). */
function Connection() {
  const status = () => (sync.offline ? 'offline' : sync.server.connection_status)
  const label = () => (sync.offline ? t('torrents.offline_short') : t(`conn.${sync.server.connection_status}` as DictKey))
  const tone = () => (status() === 'connected' ? 'ok' : status() === 'firewalled' ? 'warn' : 'danger')
  return (
    // A div: on a phone the status bar's spans give way (ellipsis), the connection dot must not.
    <div class="tp-conn" title={label()}>
      <StatusDot on={status() === 'connected'} tone={tone()} />
      <span class="tp-conn-l">{label()}</span>
    </div>
  )
}

/**
 * qBittorrent 5.3 (Web API 2.16.2) can pause its whole session (transfer/pauseSession): maindata's `session_state` is
 * then true (it is the session's "is paused"; older servers do not send it). Nothing moves until it is resumed, so the
 * status bar says so, as qBittorrent marks its window title "[PAUSED]".
 */
const sessionPaused = (): boolean => sync.server.session_state === true

/** The paused-session mark is also its way out: a click resumes the session (transfer/resumeSession). */
function SessionPaused() {
  const resume = async () => {
    try {
      await resumeSession()
      await syncNow()
    } catch (e) {
      reportError(e)
    }
  }
  return (
    <button type="button" class="tp-paused" title={`${t('torrents.session_paused_hint')}\n${t('torrents.session_resume')}`} onClick={() => void resume()}>
      <Icon name="pause" size={12} />
      <span class="tp-paused-l">{t('torrents.session_paused')}</span>
    </button>
  )
}

/** The external address(es) qBittorrent last saw, when its "show external IP in the status bar" option is on. */
const externalIp = (): string =>
  pref('status_bar_external_ip', false)
    ? [sync.server.last_external_address_v4, sync.server.last_external_address_v6].filter((a): a is string => !!a).join(' / ')
    : ''

/** ↓ / ↑ speed (limit): opens the global limit dialog. */
function Rate(props: { dir: 'dl' | 'ul' }) {
  const speed = () => (props.dir === 'dl' ? sync.server.dl_info_speed : sync.server.up_info_speed)
  const limit = () => (props.dir === 'dl' ? sync.server.dl_rate_limit : sync.server.up_rate_limit)
  const data = () => (props.dir === 'dl' ? sync.server.dl_info_data : sync.server.up_info_data)
  const title = () =>
    t(props.dir === 'dl' ? 'torrents.dl_status' : 'torrents.ul_status', { speed: formatSpeed(speed()), limit: formatLimit(limit()), data: formatSize(data()) })
  return (
    <button type="button" class="tp-rate" title={title()} aria-label={title()} onClick={() => void openGlobalLimitDialog(props.dir)}>
      <Icon name={props.dir === 'dl' ? 'down' : 'up'} size={12} />
      <span>{formatSpeed(speed())}</span>
      <Show when={limit() > 0}>
        <span class="tp-limit">({formatLimit(limit())})</span>
      </Show>
    </button>
  )
}

/**
 * The 28px status bar (openlist-web's): how many torrents and how many selected on the left; a paused session,
 * connection, DHT nodes, free space, the two speeds and the alternative-speed switch on the right.
 */
export function StatusBar(props: StatusBarProps) {
  const alt = () => sync.server.use_alt_speed_limits
  return (
    <div class="stat tp-stat" role="group" aria-label={t('torrents.status_bar')}>
      <Show when={props.shown === props.total} fallback={<Counted k="torrents.count_filtered" values={{ n: props.shown, total: props.total }} />}>
        <Counted k="torrents.count" values={{ n: props.total }} />
      </Show>
      <Show when={props.selected > 0}>
        <span class="tp-selsum">
          <Counted k="torrents.selected" values={{ n: props.selected, size: formatSize(props.selectedSize) }} />
        </span>
      </Show>
      <span class="stat-sp" />
      <Show when={sync.ready}>
        <Show when={sessionPaused()}>
          <SessionPaused />
        </Show>
        <Connection />
        <span class="tp-dht">{t('torrents.dht', { n: sync.server.dht_nodes })}</span>
        <Show when={externalIp()}>{(ip) => <span class="tp-ip">{t('torrents.external_ip', { ip: ip() })}</span>}</Show>
        <Show when={sync.server.free_space_on_disk >= 0}>
          <span class="tp-free">{t('torrents.free_space', { size: formatSize(sync.server.free_space_on_disk) })}</span>
        </Show>
        <Rate dir="dl" />
        <Rate dir="ul" />
        <button
          type="button"
          class="tp-turtle"
          classList={{ on: alt() }}
          aria-pressed={alt()}
          title={alt() ? t('torrents.alt_on') : t('torrents.alt_off')}
          aria-label={alt() ? t('torrents.alt_on') : t('torrents.alt_off')}
          onClick={() => void toggleAltSpeed()}
        >
          <Icon name="turtle" size={14} />
        </button>
      </Show>
    </div>
  )
}

/**
 * Touch multi-select: stands in for the status bar while rows are being picked. 更多 opens the selection's actions as
 * a sheet; × ends the mode.
 */
export function SelectBar(props: { count: number; all: boolean; onAll: () => void; onMore: (e: MouseEvent) => void; onClose: () => void }) {
  let bar!: HTMLDivElement
  const keepFocus = (e: MouseEvent) => e.preventDefault()
  // The bar goes when the selection empties; a button of it that had focus hands it back to the list. Its × lies over
  // the status bar's turtle: a double tap's second tap must not switch the server's alternative speed limits.
  onCleanup(() => {
    fenceTaps()
    if (bar.contains(document.activeElement)) returnFocus(null)
  })
  return (
    <div ref={bar} class="selbar" role="toolbar" aria-label={t('torrents.selected_n', { n: props.count })}>
      <span class="selbar-count">
        <Counted k="torrents.selected_n" values={{ n: props.count }} />
      </span>
      <Button onMouseDown={keepFocus} onClick={() => props.onAll()}>
        {props.all ? t('torrents.deselect_all') : t('common.select_all')}
      </Button>
      <Button icon="more" aria-haspopup="menu" onMouseDown={keepFocus} onClick={(e) => props.onMore(e)}>
        {t('common.more')}
      </Button>
      <IconButton icon="close" variant="ghost" label={t('common.cancel')} onMouseDown={keepFocus} onClick={() => props.onClose()} />
    </div>
  )
}
