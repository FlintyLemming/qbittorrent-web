import { createMemo, Match, Show, Switch } from 'solid-js'
import type { SearchPlugin } from '~/api/types'
import { t } from '~/i18n'
import { copyText } from '~/lib/copytext'
import { reportError } from '~/lib/errors'
import { narrow } from '~/state/viewport'
import { Button, IconButton } from '~/ui/Button'
import { DataTable, nextSort, type Column } from '~/ui/DataTable'
import { confirmDialog } from '~/ui/Dialog'
import { Counted, LoadError, Spinner } from '~/ui/Feedback'
import { Icon } from '~/ui/Icon'
import { openContextMenu, type MenuItem } from '~/ui/Menu'
import { toast } from '~/ui/Toast'
import { openInstallDialog, PLUGIN_LIST_URL } from './InstallDialog'
import { categoryLabel } from './labels'
import { displayName, pluginCategories, sortPlugins } from './options'
import {
  installPlugins,
  loadPlugins,
  plugins,
  pluginsError,
  pluginsPending,
  pluginsRefreshing,
  pluginsState,
  setPluginsEnabled,
  uninstallPlugins,
  updatePlugins,
} from './plugins'
import { hostOf, safeLink } from './results'
import { pluginSort, pluginWidths, setPluginSort, setPluginWidths } from './ui'
import { createGrid, type MenuAt } from './useGrid'

/** id of this view's tab panel (the page's 搜索插件 tab controls it). */
export const PLUGINS_PANEL = 'sr-view-plugins'

const ROW_H = 28
const NARROW_ROW_H = 48
const keepFocus = (e: MouseEvent) => e.preventDefault()

/**
 * The `.sw` switch of a row. Not the shared Switch: the table is one tab stop (its keys switch the rows: Enter), so the
 * switch stays out of the tab order, and switching it must not select the row.
 */
function EnabledSwitch(props: { plugin: SearchPlugin }) {
  return (
    <input
      type="checkbox"
      role="switch"
      class="sw"
      tabindex="-1"
      checked={props.plugin.enabled}
      aria-label={t('search.enable_of', { name: displayName(props.plugin) })}
      onClick={(e) => e.stopPropagation()} // switching is not selecting the row
      onDblClick={(e) => e.stopPropagation()}
      onChange={(e) => {
        const el = e.currentTarget
        const want = el.checked
        el.checked = props.plugin.enabled // stays as the list says until the list changes
        void setPluginsEnabled([props.plugin.name], want).catch(reportError)
      }}
    />
  )
}

/** A plugin's site, when it is an http(s) link. */
function UrlCell(props: { url: string }) {
  return (
    <Show when={safeLink(props.url)} fallback={<span>{props.url}</span>}>
      {(href) => (
        <a
          class="mg-link sr-url"
          href={href()}
          target="_blank"
          rel="noopener noreferrer"
          tabindex="-1"
          onMouseDown={(e) => e.preventDefault()}
          onClick={(e) => e.stopPropagation()}
        >
          {props.url}
        </a>
      )}
    </Show>
  )
}

/** The dialog sends the install itself: a refusal (no Python on the server) stays in it, with the links typed. */
async function install(): Promise<void> {
  await openInstallDialog(installPlugins)
}

async function update(): Promise<void> {
  await updatePlugins().catch(reportError)
}

/** #/search/plugins: the server's search plugins — switch on or off, install from links, uninstall, update. */
export function PluginsView() {
  const shown = createMemo(() => sortPlugins(plugins(), pluginSort()))
  const order = createMemo(() => shown().map((p) => p.name))
  const rowH = () => (narrow() ? NARROW_ROW_H : ROW_H)
  const grid = createGrid({ order, rowHeight: rowH, openMenu: (e, at) => showMenu(e, at) })
  const byName = createMemo(() => new Map(plugins().map((p) => [p.name, p])))
  const pluginsOf = (keys: string[]) => keys.flatMap((k) => byName().get(k) ?? [])
  /** Keys and menus act on the selection, else on the keyboard's cursor row; the toolbar only on what is selected. */
  const targets = () => pluginsOf(grid.targetKeys())
  const selected = () => pluginsOf(grid.selectedKeys())
  const enabledCount = () => plugins().filter((p) => p.enabled).length

  const uninstall = async (list: SearchPlugin[]) => {
    if (!list.length) return
    const ok = await confirmDialog({
      title: t('search.uninstall_title'),
      message: list.length === 1 ? t('search.uninstall_one', { name: displayName(list[0]!) }) : t('search.uninstall_many', { n: list.length }),
      okText: t('search.uninstall'),
      danger: true,
    })
    if (!ok) return
    try {
      await uninstallPlugins(list.map((p) => p.name))
      toast.success(t('search.uninstalled_n', { n: list.length }))
    } catch (e) {
      reportError(e)
    }
  }
  const refresh = () => void loadPlugins({ report: true })

  const menuItems = (list: SearchPlugin[]): MenuItem[] => {
    const allOn = list.every((p) => p.enabled)
    const one = list.length === 1 ? list[0] : undefined
    return [
      {
        id: 'enable',
        label: allOn ? t('search.disable') : t('search.enable'),
        icon: allOn ? 'pause' : 'play',
        shortcut: 'Enter',
        onSelect: () => void setPluginsEnabled(list.map((p) => p.name), !allOn).catch(reportError),
      },
      { separator: true },
      { id: 'site', label: t('search.open_site'), icon: 'external', disabled: !one || !safeLink(one.url), onSelect: () => one && window.open(safeLink(one.url), '_blank', 'noopener,noreferrer') },
      {
        id: 'copy-url',
        label: t('search.copy_url'),
        icon: 'copy',
        onSelect: () => void copyText(list.map((p) => p.url).join('\n')).then((ok) => (ok ? toast.success(t('common.copied')) : toast.error(t('common.copy_failed')))),
      },
      { separator: true },
      { id: 'uninstall', label: t('search.uninstall_dots'), icon: 'delete', danger: true, shortcut: 'Del', onSelect: () => void uninstall(list) },
    ]
  }
  function showMenu(e: MouseEvent | KeyboardEvent, at?: MenuAt) {
    const list = targets()
    if (!list.length) return
    const label = list.length === 1 ? displayName(list[0]!) : t('search.selected', { n: list.length })
    openContextMenu(e, menuItems(list), { label, at })
  }
  /** Enter switches the selection on or off (the menu's first item), Delete uninstalls it. */
  const moreKeys = (e: KeyboardEvent) => {
    if (e.ctrlKey || e.metaKey || e.altKey || e.shiftKey) return false
    const list = targets()
    if (e.key === 'Enter' && list.length) {
      void setPluginsEnabled(
        list.map((p) => p.name),
        !list.every((p) => p.enabled),
      ).catch(reportError)
      return true
    }
    if (e.key === 'Delete') {
      void uninstall(list)
      return true
    }
    return false
  }

  const categoriesTitle = (p: SearchPlugin) =>
    pluginCategories(p)
      .map(categoryLabel)
      .join(t('search.list_sep'))

  const columns = createMemo((): Column<SearchPlugin>[] => {
    const enabled: Column<SearchPlugin> = {
      id: 'enabled',
      label: t('search.pcol_enabled'),
      width: 72,
      align: 'center',
      sortable: true,
      class: 'sr-swc',
      render: (p) => <EnabledSwitch plugin={p} />,
    }
    if (narrow())
      return [
        {
          id: 'name',
          label: t('search.pcol_name'),
          width: 140,
          grow: true,
          sortable: true,
          render: (p) => (
            <div class="sr-two">
              <span class="sr-t1">{displayName(p)}</span>
              <span class="sr-t2">{[p.version, hostOf(p.url)].filter(Boolean).join(' · ')}</span>
            </div>
          ),
        },
        { ...enabled, width: 56 },
        {
          id: 'more',
          label: '',
          title: t('common.more'),
          width: 44,
          align: 'center',
          class: 'sr-more',
          render: (p) => (
            <IconButton
              icon="more"
              variant="ghost"
              tabindex="-1"
              label={t('common.more')}
              aria-label={t('search.more_of', { name: displayName(p) })}
              onClick={(e) => {
                e.stopPropagation()
                if (!grid.sel().selected.has(p.name)) grid.apply({ t: 'click', name: p.name })
                showMenu(e)
              }}
            />
          ),
        },
      ]
    return [
      {
        id: 'name',
        label: t('search.pcol_name'),
        width: 200,
        grow: true,
        sortable: true,
        cellTitle: (p) => `${displayName(p)} (${p.name})`,
        render: (p) => (
          <span class="sr-pname">
            <Icon name="plug" size={14} />
            <span class="sr-name">{displayName(p)}</span>
          </span>
        ),
      },
      { id: 'version', label: t('search.pcol_version'), width: 90, muted: true, sortable: true, render: (p) => p.version },
      { id: 'url', label: t('search.pcol_url'), width: 280, sortable: true, cellTitle: (p) => p.url, render: (p) => <UrlCell url={p.url} /> },
      enabled,
      {
        id: 'cats',
        label: t('search.pcol_cats'),
        width: 84,
        align: 'right',
        muted: true,
        sortable: true,
        cellTitle: (p) => categoriesTitle(p) || undefined,
        render: (p) => pluginCategories(p).length,
      },
    ]
  })

  const pendingText = () => (pluginsPending() === 'install' ? t('search.installing') : pluginsPending() === 'update' ? t('search.updating') : '')

  return (
    <div class="sr-pv" id={PLUGINS_PANEL} role="tabpanel" aria-label={t('search.view_plugins')}>
      <div class="bar2 sr-pbar" role="toolbar" aria-label={t('search.plugins_bar')}>
        <Button variant="primary" icon="plus" disabled={!!pluginsPending()} onMouseDown={keepFocus} onClick={() => void install()}>
          {t('search.install')}
        </Button>
        <Show when={!narrow()}>
          <span class="vsep" />
        </Show>
        <Show
          when={!narrow()}
          fallback={
            <>
              <IconButton icon="download" label={t('search.update_all')} disabled={!!pluginsPending() || plugins().length === 0} onClick={() => void update()} />
              <IconButton icon="delete" label={t('search.uninstall')} disabled={grid.selectedKeys().length === 0} onClick={() => void uninstall(selected())} />
            </>
          }
        >
          <Button icon="download" disabled={!!pluginsPending() || plugins().length === 0} onMouseDown={keepFocus} onClick={() => void update()}>
            {t('search.update_all')}
          </Button>
          <Button icon="delete" disabled={grid.selectedKeys().length === 0} onMouseDown={keepFocus} onClick={() => void uninstall(selected())}>
            {t('search.uninstall')}
          </Button>
        </Show>
        <span class="sp" />
        <IconButton icon="refresh" label={t('common.refresh')} disabled={pluginsRefreshing()} onMouseDown={keepFocus} onClick={refresh} />
      </div>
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
            <div class="empty-title">{t('search.plugins_empty')}</div>
            <div class="empty-hint">{t('search.plugins_empty_hint')}</div>
            <div class="empty-acts">
              <Button variant="primary" icon="plus" disabled={!!pluginsPending()} onClick={() => void install()}>
                {t('search.install')}
              </Button>
              <a class="btn" href={PLUGIN_LIST_URL} target="_blank" rel="noopener noreferrer">
                <Icon name="external" size={14} />
                {t('search.plugin_list')}
              </a>
            </div>
          </div>
        </Match>
        <Match when={true}>
          <div class="sr-table" ref={grid.setWrap}>
            <DataTable
              class={grid.gridClass('sr-grid sr-pgrid')}
              label={t('search.plugins_table')}
              multiselectable
              columns={columns()}
              rows={shown()}
              rowKey={(p) => p.name}
              rowHeight={rowH()}
              sort={pluginSort()}
              onSort={(col) => setPluginSort(nextSort(pluginSort(), col, col === 'enabled' || col === 'cats'))}
              widths={pluginWidths()}
              onResize={(col, w) => setPluginWidths({ ...pluginWidths(), [col]: w })}
              selected={(k) => grid.sel().selected.has(k)}
              cursor={grid.sel().cursor}
              dim={(p) => !p.enabled}
              onRowMouseDown={(e) => grid.onRowMouseDown(e)}
              onRowClick={(e, p) => grid.onRowClick(e, p.name)}
              onRowContextMenu={(e, p) => grid.onRowContextMenu(e, p.name)}
              onKeyDown={(e) => grid.onKeyDown(e, moreKeys)}
              ref={grid.setList}
            />
          </div>
        </Match>
      </Switch>
      <div class="stat sr-stat">
        <Counted k="search.plugins_count" values={{ total: plugins().length, n: enabledCount() }} />
        <Show when={grid.selectedKeys().length > 0}>
          <Counted k="search.selected" values={{ n: grid.selectedKeys().length }} />
        </Show>
        <span class="stat-sp" />
        <Show when={pendingText()}>
          <span class="sr-st">
            <span class="spinner sr-spin" aria-hidden="true" />
            <span class="sr-st-t">{pendingText()}</span>
          </span>
        </Show>
      </div>
    </div>
  )
}
