import { createMemo, Show } from 'solid-js'
import * as api from '~/api'
import type { WebSeed } from '~/api/types'
import { t } from '~/i18n'
import { reportError } from '~/lib/errors'
import { sync, syncNow } from '~/state/sync'
import { narrow } from '~/state/viewport'
import { Button, IconButton } from '~/ui/Button'
import type { Column } from '~/ui/DataTable'
import { confirmDialog } from '~/ui/Dialog'
import { Spinner } from '~/ui/Feedback'
import type { MenuItem } from '~/ui/Menu'
import { inputDialog } from './dialogs'
import { tableLayout } from './layout'
import { createPolled } from './poller'
import type { TabProps } from './slot'
import { createTableSel, isModLetter, sameList, shortcutLabel } from './tablesel'
import { TableView } from './TableView'
import { isUrl, parseUrlList, WEBSEED_SCHEMES } from './trackers'
import { copyAndTell, pollable } from './util'
import { canEditWebSeeds, webSeedEditError } from './webseeds'

/** A failed edit of `hash`'s web seeds (see webSeedEditError). */
const onEditError =
  (hash: string) =>
  (e: unknown): never =>
    webSeedEditError(e, !sync.ready || !!sync.torrents[hash])

/** HTTP 源: the torrent's web seeds (url-list), editable on servers that have the endpoints (qBittorrent 5.1+). */
export function WebSeedsTab(props: TabProps) {
  const polled = createPolled<WebSeed[]>({
    hash: () => props.hash,
    cache: 'webseeds',
    allowed: pollable(() => props.hash),
    load: (hash, signal) => api.torrents.webseeds(hash, signal),
  })
  const editable = canEditWebSeeds

  const layout = tableLayout('webseeds')
  const order = createMemo(
    () => {
      const urls = [...new Set((polled.data() ?? []).map((w) => w.url))]
      const s = layout.sort()
      if (s) urls.sort((a, b) => a.localeCompare(b, undefined, { numeric: true }) * (s.desc ? -1 : 1))
      return urls
    },
    [],
    { equals: sameList },
  )
  const ts = createTableSel(order)
  const chosen = ts.keys

  const after = async () => {
    await polled.refresh()
    void syncNow()
  }

  const add = () => {
    if (!editable()) return
    const hash = props.hash
    void inputDialog({
      title: t('details.ws.add_title'),
      label: t('details.ws.add_label'),
      placeholder: 'https://mirror.example.org/files/',
      okText: t('common.add'),
      multiline: true,
      mono: true,
      validate: (text) => {
        const r = parseUrlList(text, WEBSEED_SCHEMES)
        return r.bad.length ? t('details.ws.bad_url', { url: r.bad[0]! }) : null
      },
      submit: async (text) => {
        await api.torrents.addWebSeeds(hash, parseUrlList(text, WEBSEED_SCHEMES).urls).catch(onEditError(hash))
        await after()
      },
    })
  }

  const edit = () => {
    const url = chosen()[0]
    if (!editable() || chosen().length !== 1 || !url) return
    const hash = props.hash
    void inputDialog({
      title: t('details.ws.edit_title'),
      label: t('details.ws.url'),
      initial: url,
      mono: true,
      validate: (text) => (isUrl(text, WEBSEED_SCHEMES) ? null : t('details.ws.bad_url', { url: text.trim() })),
      submit: async (text) => {
        const next = text.trim()
        if (next === url) return
        await api.torrents.editWebSeed(hash, url, next).catch(onEditError(hash))
        await after()
      },
    })
  }

  const remove = async () => {
    const urls = chosen()
    if (!editable() || !urls.length) return
    const hash = props.hash
    const ok = await confirmDialog({
      title: t('details.ws.remove'),
      message: t('details.ws.remove_confirm', { n: urls.length }),
      okText: t('common.remove'),
      danger: true,
    })
    if (!ok) return
    try {
      await api.torrents.removeWebSeeds(hash, urls).catch(onEditError(hash))
      await after()
    } catch (e) {
      reportError(e)
    }
  }

  const copy = () => {
    if (chosen().length) void copyAndTell(chosen().join('\n'))
  }

  const menuItems = (): MenuItem[] => {
    const items: MenuItem[] = []
    if (editable())
      items.push(
        { id: 'add', label: t('details.ws.add'), icon: 'plus', onSelect: add },
        { id: 'edit', label: t('details.ws.edit'), icon: 'edit', shortcut: 'F2', disabled: chosen().length !== 1, onSelect: edit },
        {
          id: 'remove',
          label: t('details.ws.remove'),
          icon: 'delete',
          danger: true,
          shortcut: 'Del',
          disabled: !chosen().length,
          onSelect: () => void remove(),
        },
        { separator: true },
      )
    items.push({ id: 'copy', label: t('details.ws.copy'), icon: 'copy', shortcut: shortcutLabel('C'), disabled: !chosen().length, onSelect: copy })
    return items
  }

  props.slot.use(
    <>
      <Show when={editable()}>
        <Show when={!narrow()} fallback={<IconButton icon="plus" label={t('details.ws.add')} onClick={add} />}>
          <Button icon="plus" onClick={add}>
            {t('common.add')}
          </Button>
        </Show>
        <IconButton icon="edit" label={t('details.ws.edit')} disabled={chosen().length !== 1} onClick={edit} />
        <IconButton icon="delete" label={t('details.ws.remove')} disabled={!chosen().length} onClick={() => void remove()} />
      </Show>
      <IconButton icon="copy" label={t('details.ws.copy')} disabled={!chosen().length} onClick={copy} />
    </>,
  )

  const columns = (): Column<string>[] => [
    { id: 'url', label: t('details.ws.url'), width: 300, grow: true, sortable: true, render: (k) => k, cellTitle: (k) => k },
  ]

  // Built once per state: the table tests it before showing it, which would build it twice.
  const empty = createMemo(() => (polled.loading() ? <Spinner /> : t('details.ws.empty')))

  return (
    <TableView
      label={t('details.ws.label')}
      columns={columns()}
      rows={order()}
      sel={ts}
      sort={layout.sort()}
      onSort={layout.onSort}
      widths={layout.widths()}
      onResize={layout.onResize}
      error={polled.error()}
      onRetry={() => void polled.refresh()}
      empty={empty()}
      menu={menuItems}
      menuLabel={t('details.tab.webseeds')}
      onActivate={edit}
      onKeyDown={(e) => {
        if (e.key === 'Delete' || (e.key === 'Backspace' && e.metaKey)) void remove()
        else if (e.key === 'F2' || e.key === 'Enter') edit()
        else if (isModLetter(e, 'c')) copy()
        else if (e.key === 'Insert') add()
        else return false
        e.preventDefault()
        return true
      }}
    />
  )
}
