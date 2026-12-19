import { createComputed, createMemo, Show } from 'solid-js'
import { createStore, reconcile } from 'solid-js/store'
import * as api from '~/api'
import type { Tracker } from '~/api/types'
import { t } from '~/i18n'
import { reportError } from '~/lib/errors'
import { syncNow } from '~/state/sync'
import { narrow } from '~/state/viewport'
import { Button, IconButton } from '~/ui/Button'
import type { Column } from '~/ui/DataTable'
import { confirmDialog } from '~/ui/Dialog'
import { Spinner } from '~/ui/Feedback'
import type { MenuItem } from '~/ui/Menu'
import { toast } from '~/ui/Toast'
import { GlyphButton } from './controls'
import { inputDialog } from './dialogs'
import { tableLayout } from './layout'
import { createPolled } from './poller'
import type { TabProps } from './slot'
import { createTableSel, isModLetter, sameList, shortcutLabel } from './tablesel'
import { TableView } from './TableView'
import {
  isSpecialTracker,
  isUrl,
  parseUrlList,
  sortTrackers,
  tierText,
  TRACKER_SCHEMES,
  trackerLabel,
  trackerStatus,
} from './trackers'
import { copyAndTell, count, pollable } from './util'

const NUMERIC = new Set(['peers', 'seeds', 'leeches', 'downloaded'])

/** 跟踪器: the torrent's trackers (DHT / PeX / LSD first) with add, edit, remove, copy and reannounce. */
export function TrackersTab(props: TabProps) {
  const polled = createPolled<Tracker[]>({
    hash: () => props.hash,
    cache: 'trackers',
    allowed: pollable(() => props.hash),
    load: (hash, signal) => api.torrents.trackers(hash, signal),
  })
  const [items, setItems] = createStore<Record<string, Tracker>>({})
  // Before the rows render, so a new row never shows a blank tracker first.
  createComputed(() => setItems(reconcile(Object.fromEntries((polled.data() ?? []).map((tr) => [tr.url, tr])))))

  const layout = tableLayout('trackers', (col) => NUMERIC.has(col))
  const order = createMemo(() => sortTrackers(polled.data() ?? [], layout.sort()).map((tr) => tr.url), [], { equals: sameList })
  const ts = createTableSel(order)
  /** The selected real trackers (the DHT / PeX / LSD rows cannot be changed). */
  const chosen = createMemo(() => ts.keys().filter((u) => !isSpecialTracker(u)))

  const after = async () => {
    await polled.refresh()
    void syncNow()
  }

  const add = () => {
    const hash = props.hash
    void inputDialog({
      title: t('details.tr.add_title'),
      label: t('details.tr.add_label'),
      placeholder: 'udp://tracker.example.org:1337/announce',
      okText: t('common.add'),
      multiline: true,
      mono: true,
      validate: (text) => {
        const r = parseUrlList(text, TRACKER_SCHEMES)
        return r.bad.length ? t('details.tr.bad_url', { url: r.bad[0]! }) : null
      },
      submit: async (text) => {
        await api.torrents.addTrackers(hash, parseUrlList(text, TRACKER_SCHEMES).urls)
        await after()
      },
    })
  }

  const edit = () => {
    const url = chosen()[0]
    if (chosen().length !== 1 || !url) return
    const hash = props.hash
    void inputDialog({
      title: t('details.tr.edit_title'),
      label: t('details.tr.edit_label'),
      initial: url,
      mono: true,
      validate: (text) => (isUrl(text, TRACKER_SCHEMES) ? null : t('details.tr.bad_url', { url: text.trim() })),
      submit: async (text) => {
        const next = text.trim()
        if (next === url) return
        await api.torrents.editTracker(hash, url, next)
        await after()
      },
    })
  }

  const remove = async () => {
    const urls = chosen()
    if (!urls.length) return
    const hash = props.hash
    const ok = await confirmDialog({
      title: t('details.tr.remove_title'),
      message: t('details.tr.remove_confirm', { n: urls.length }),
      okText: t('common.remove'),
      danger: true,
    })
    if (!ok) return
    try {
      await api.torrents.removeTrackers(hash, urls)
      await after()
    } catch (e) {
      reportError(e)
    }
  }

  const copy = () => {
    if (chosen().length) void copyAndTell(chosen().join('\n'))
  }

  const reannounce = async () => {
    try {
      await api.torrents.reannounce([props.hash])
      toast.success(t('details.reannounced'))
      await after()
    } catch (e) {
      reportError(e)
    }
  }

  const menuItems = (): MenuItem[] => [
    { id: 'add', label: t('details.tr.add'), icon: 'plus', onSelect: add },
    { id: 'edit', label: t('details.tr.edit'), icon: 'edit', shortcut: 'F2', disabled: chosen().length !== 1, onSelect: edit },
    {
      id: 'remove',
      label: t('details.tr.remove'),
      icon: 'delete',
      danger: true,
      shortcut: 'Del',
      disabled: !chosen().length,
      onSelect: () => void remove(),
    },
    { separator: true },
    { id: 'copy', label: t('details.tr.copy'), icon: 'copy', shortcut: shortcutLabel('C'), disabled: !chosen().length, onSelect: copy },
    { separator: true },
    { id: 'reannounce', label: t('details.reannounce'), icon: 'refresh', onSelect: () => void reannounce() },
  ]

  props.slot.use(
    <>
      <Show when={!narrow()} fallback={<IconButton icon="plus" label={t('details.tr.add')} onClick={add} />}>
        <Button icon="plus" onClick={add}>
          {t('common.add')}
        </Button>
      </Show>
      <IconButton icon="edit" label={t('details.tr.edit')} disabled={chosen().length !== 1} onClick={edit} />
      <IconButton icon="delete" label={t('details.tr.remove')} disabled={!chosen().length} onClick={() => void remove()} />
      <IconButton icon="copy" label={t('details.tr.copy')} disabled={!chosen().length} onClick={copy} />
      <GlyphButton glyph="announce" label={t('details.reannounce')} onClick={() => void reannounce()} />
    </>,
  )

  const status = (k: string) => {
    const st = trackerStatus(items[k]?.status ?? 1)
    return <span class={`td-st ${st.tone}`}>{t(st.key)}</span>
  }
  const urlCell = (k: string) => (isSpecialTracker(k) ? <span class="td-sys">{trackerLabel(k)}</span> : k)

  const wide = (): Column<string>[] => [
    { id: 'tier', label: t('details.tr.tier'), width: 56, align: 'right', muted: true, sortable: true, render: (k) => tierText(items[k]?.tier ?? '') },
    { id: 'url', label: t('details.tr.url'), width: 280, grow: true, sortable: true, render: urlCell, cellTitle: (k) => k },
    { id: 'status', label: t('details.tr.status'), width: 100, sortable: true, render: status },
    { id: 'peers', label: t('details.tr.peers'), width: 64, align: 'right', muted: true, sortable: true, render: (k) => count(items[k]?.num_peers) },
    { id: 'seeds', label: t('details.tr.seeds'), width: 64, align: 'right', muted: true, sortable: true, render: (k) => count(items[k]?.num_seeds) },
    { id: 'leeches', label: t('details.tr.leeches'), width: 64, align: 'right', muted: true, sortable: true, render: (k) => count(items[k]?.num_leeches) },
    { id: 'downloaded', label: t('details.tr.downloaded'), width: 84, align: 'right', muted: true, sortable: true, render: (k) => count(items[k]?.num_downloaded) },
    { id: 'msg', label: t('details.tr.msg'), width: 240, sortable: true, render: (k) => items[k]?.msg ?? '', cellTitle: (k) => items[k]?.msg || undefined },
  ]
  // A phone: one cell of two lines (URL; status · peers / seeds / leeches · message).
  const stacked = (): Column<string>[] => [
    {
      id: 'url',
      label: t('details.tab.trackers'),
      width: 200,
      grow: true,
      sortable: true,
      render: (k) => (
        <div class="td-two">
          <div class="td-l1">{urlCell(k)}</div>
          <div class="td-l2">
            {status(k)}
            <span>
              {t('details.tr.counts', { peers: count(items[k]?.num_peers), seeds: count(items[k]?.num_seeds), leeches: count(items[k]?.num_leeches) })}
            </span>
            <Show when={items[k]?.msg}>
              <span class="td-msg">{items[k]?.msg}</span>
            </Show>
          </div>
        </div>
      ),
    },
  ]
  const columns = createMemo(() => (narrow() ? stacked() : wide()))

  // Built once per state: the table tests it before showing it, which would build it twice.
  const empty = createMemo(() => (polled.loading() ? <Spinner /> : t('details.tr.empty')))

  return (
    <TableView
      label={t('details.tr.label')}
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
      menuLabel={t('details.tab.trackers')}
      onActivate={(k) => {
        if (!isSpecialTracker(k)) edit()
      }}
      dim={(k) => isSpecialTracker(k) && items[k]?.status === 0}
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
