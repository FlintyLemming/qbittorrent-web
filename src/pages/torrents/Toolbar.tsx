import { Show } from 'solid-js'
import { t } from '~/i18n'
import { Button, IconButton } from '~/ui/Button'
import { Icon } from '~/ui/Icon'
import { openMenuFrom, type MenuItem } from '~/ui/Menu'
import { SearchBox } from '~/ui/SearchBox'

export interface ToolbarProps {
  phone: boolean
  /** How many torrents are selected; start / stop say whether any of them can. */
  selected: number
  canStart: boolean
  canStop: boolean
  search: string
  onSearch: (v: string) => void
  onAdd: () => void
  addItems: () => MenuItem[]
  onStart: () => void
  onStop: () => void
  onDelete: () => void
  /** The selection's full menu (更多). */
  moreItems: () => MenuItem[]
  /** The column chooser (a menu that stays open while columns are ticked). */
  onColumns: (e: MouseEvent) => void
  detailsOpen: boolean
  onToggleDetails: () => void
  /** Phone: the filter drawer, and whether a filter is on (its button shows a dot). */
  onFilters: () => void
  filtered: boolean
  sortItems: () => MenuItem[]
  /** ↓ in the search box: on to the list. */
  onSearchDown: () => void
}

/** A press on a toolbar button leaves focus where it was (the list keeps its keys), as openlist-web's toolbars do. */
const keepFocus = (e: MouseEvent) => e.preventDefault()

/** Opens a menu, or nothing when it would be empty (the actions part may offer none for a selection). */
function menu(e: MouseEvent, items: MenuItem[]): void {
  openMenuFrom(e, items.length ? items : [{ id: 'none', label: t('torrents.no_actions'), info: true }])
}

/**
 * The 42px toolbar (openlist-web's transfer toolbar): blue 添加 with its menu, then start / stop / delete / more for the
 * selection, the name filter, the column chooser and the details toggle. Phones get 筛选, 添加, the filter and 排序
 * (the selection's actions are in its sheet and the selection bar).
 */
export function Toolbar(props: ToolbarProps) {
  const none = () => props.selected === 0
  const searchKey = (e: KeyboardEvent) => {
    if (e.key !== 'ArrowDown' || e.isComposing) return
    e.preventDefault()
    props.onSearchDown()
  }
  return (
    <div class="bar2 tp-bar" role="toolbar" aria-label={t('torrents.toolbar')}>
      <Show when={props.phone}>
        <span class="tp-dotwrap">
          <IconButton icon="menu" label={t('torrents.filters')} onMouseDown={keepFocus} onClick={() => props.onFilters()} />
          <Show when={props.filtered}>
            <span class="tp-dot" aria-hidden="true" />
          </Show>
        </span>
      </Show>
      <span class="tp-split">
        <Button variant="primary" icon="plus" onMouseDown={keepFocus} onClick={() => props.onAdd()}>
          {t('common.add')}
        </Button>
        <button
          type="button"
          class="btn primary tp-split-caret"
          aria-label={t('torrents.add_more')}
          title={t('torrents.add_more')}
          aria-haspopup="menu"
          onMouseDown={keepFocus}
          onClick={(e) => openMenuFrom(e, props.addItems())}
        >
          <Icon name="chevron-down" size={12} />
        </button>
      </span>
      <Show
        when={!props.phone}
        fallback={
          <>
            <span class="sp" />
            <SearchBox class="tp-search" value={props.search} onInput={props.onSearch} placeholder={t('torrents.search')} onKeyDown={searchKey} />
            <IconButton icon="sort" label={t('torrents.sort')} aria-haspopup="menu" onMouseDown={keepFocus} onClick={(e) => menu(e, props.sortItems())} />
          </>
        }
      >
        <span class="vsep" />
        {/* On narrower windows these three keep only their icons (their words become the tooltip). */}
        <Button icon="play" title={t('torrents.start')} aria-label={t('torrents.start')} disabled={!props.canStart} onMouseDown={keepFocus} onClick={() => props.onStart()}>
          <span class="tp-bl">{t('torrents.start')}</span>
        </Button>
        <Button icon="pause" title={t('torrents.stop')} aria-label={t('torrents.stop')} disabled={!props.canStop} onMouseDown={keepFocus} onClick={() => props.onStop()}>
          <span class="tp-bl">{t('torrents.stop')}</span>
        </Button>
        <Button icon="delete" title={t('torrents.delete')} aria-label={t('torrents.delete')} disabled={none()} onMouseDown={keepFocus} onClick={() => props.onDelete()}>
          <span class="tp-bl">{t('torrents.delete')}</span>
        </Button>
        <Button caret disabled={none()} aria-haspopup="menu" onMouseDown={keepFocus} onClick={(e) => menu(e, props.moreItems())}>
          {t('common.more')}
        </Button>
        <span class="sp" />
        <SearchBox class="tp-search" value={props.search} onInput={props.onSearch} placeholder={t('torrents.search')} onKeyDown={searchKey} />
        <IconButton icon="columns" label={t('torrents.columns')} aria-haspopup="menu" onMouseDown={keepFocus} onClick={(e) => props.onColumns(e)} />
        <IconButton
          icon="panel-bottom"
          label={t('torrents.details_toggle')}
          aria-pressed={props.detailsOpen}
          onMouseDown={keepFocus}
          onClick={() => props.onToggleDetails()}
        />
      </Show>
    </div>
  )
}
