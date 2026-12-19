import { createComputed, createMemo, createSignal, on, Show } from 'solid-js'
import { createStore, reconcile } from 'solid-js/store'
import * as api from '~/api'
import { apiAtLeast } from '~/api/version'
import { t } from '~/i18n'
import { reportError } from '~/lib/errors'
import { formatDuration } from '~/lib/format'
import { isStopped } from '~/lib/torrent'
import { durationLabels } from '~/lib/units'
import { sync, syncNow } from '~/state/sync'
import { narrow } from '~/state/viewport'
import { Button, IconButton } from '~/ui/Button'
import type { Column } from '~/ui/DataTable'
import { confirmDialog } from '~/ui/Dialog'
import { Spinner } from '~/ui/Feedback'
import { Icon } from '~/ui/Icon'
import type { MenuItem } from '~/ui/Menu'
import { toast } from '~/ui/Toast'
import { Ctl, GlyphButton } from './controls'
import { inputDialog, trackerEditDialog } from './dialogs'
import { tableLayout } from './layout'
import { createPolled } from './poller'
import { editTrackerEntry, reannounceTrackers } from './requests'
import type { TabProps } from './slot'
import { createTableSel, isModLetter, sameList, shortcutLabel } from './tablesel'
import { TableView } from './TableView'
import {
  announceIn,
  isSpecialTracker,
  isUrl,
  parseUrlList,
  tierText,
  TRACKER_SCHEMES,
  trackerChange,
  trackerLabel,
  trackerOrder,
  trackerRows,
  trackerStatus,
  type TrackerEntry,
  type TrackerRow,
} from './trackers'
import { copyAndTell, count, pollable } from './util'

const NUMERIC = new Set(['peers', 'seeds', 'leeches', 'downloaded'])

/**
 * 跟踪器: the torrent's trackers (DHT / PeX / LSD first) with add, edit (URL; the tier too on Web API 2.13+), remove,
 * copy and reannounce (to the selected trackers on 2.11.10+). On 2.13+ a tracker opens onto its announce endpoints and
 * a 下次汇报 column counts down to its next announce.
 */
export function TrackersTab(props: TabProps) {
  const polled = createPolled<TrackerEntry[]>({
    hash: () => props.hash,
    cache: 'trackers',
    allowed: pollable(() => props.hash),
    load: (hash, signal) => api.torrents.trackers(hash, signal),
  })
  const [items, setItems] = createStore<Record<string, TrackerRow>>({})
  // Before the rows render, so a new row never shows a blank tracker first.
  createComputed(() => setItems(reconcile(trackerRows(polled.data() ?? []))))
  /** When the answer came: the next-announce countdown moves on with each poll. */
  const now = createMemo(() => (polled.data(), Date.now() / 1000))

  // Trackers opened onto their endpoints (closed by default, as in qBittorrent); a new torrent starts closed.
  const [open, setOpen] = createSignal<ReadonlySet<string>>(new Set())
  createComputed(on(() => props.hash, () => setOpen(new Set<string>()), { defer: true }))
  const isOpen = (url: string) => open().has(url)
  const toggleOpen = (url: string, to = !isOpen(url)) =>
    setOpen((s) => {
      const next = new Set(s)
      if (to) next.add(url)
      else next.delete(url)
      return next
    })

  const layout = tableLayout('trackers', (col) => NUMERIC.has(col))
  const order = createMemo(() => trackerOrder(polled.data() ?? [], layout.sort(), isOpen), [], { equals: sameList })
  const ts = createTableSel(order)
  /** A real tracker's row (not DHT / PeX / LSD, not an endpoint): the rows that can be changed. */
  const editable = (k: string) => !!items[k] && items[k]!.endpoint === undefined && !isSpecialTracker(k)
  /** The selected real trackers. */
  const chosen = createMemo(() => ts.keys().filter(editable))
  const hasEndpoints = createMemo(() => (polled.data() ?? []).some((tr) => !!tr.endpoints?.length))
  // Web API 2.13+ sends next_announce for every real tracker.
  const hasNext = createMemo(() => (polled.data() ?? []).some((tr) => tr.next_announce !== undefined))
  const stopped = () => {
    const tor = sync.torrents[props.hash]
    return !!tor && isStopped(tor.state)
  }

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
    const tier = items[url]?.tier ?? ''
    void trackerEditDialog({
      url,
      // Web API 2.13 lets editTracker set the tier as well.
      tier: apiAtLeast('2.13.0') ? Number(tierText(tier) || 0) : null,
      validateUrl: (text) => (isUrl(text, TRACKER_SCHEMES) ? null : t('details.tr.bad_url', { url: text.trim() })),
      submit: async (next) => {
        const change = trackerChange(url, tier, next)
        if (!change) return
        await editTrackerEntry(hash, url, change)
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

  const reannounce = async (urls?: readonly string[]) => {
    try {
      if (urls) await reannounceTrackers(props.hash, urls)
      else await api.torrents.reannounce([props.hash])
      toast.success(t('details.reannounced'))
      await after()
    } catch (e) {
      reportError(e)
    }
  }

  const menuItems = (): MenuItem[] => {
    // torrents/reannounce takes a list of trackers from Web API 2.11.10 (qBittorrent 5.2).
    const some = apiAtLeast('2.11.10')
    return [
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
      ...(some
        ? ([
            {
              id: 'reannounce-selected',
              label: t('details.tr.reannounce_selected'),
              icon: 'refresh',
              // As qBittorrent: a stopped torrent does not announce.
              disabled: !chosen().length || stopped(),
              onSelect: () => void reannounce(chosen()),
            },
          ] satisfies MenuItem[])
        : []),
      { id: 'reannounce', label: some ? t('details.tr.reannounce_all') : t('details.reannounce'), icon: 'refresh', onSelect: () => void reannounce() },
    ]
  }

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
    const r = items[k]
    const st = trackerStatus(r?.status ?? 1, r?.updating)
    return <span class={`td-st ${st.tone}`}>{t(st.key)}</span>
  }
  const urlCell = (k: string) => {
    const r = () => items[k]
    return (
      <Show
        when={r()?.endpoint === undefined}
        fallback={
          <div class="td-tree td-ep" style={{ '--td-depth': '1' }}>
            <span class="td-ar" aria-hidden="true" />
            <span class="td-fname">{r()?.endpoint}</span>
            <span class="td-bt" title={`${t('details.tr.bt_protocol')} v${r()?.btVersion ?? 1}`}>
              v{r()?.btVersion ?? 1}
            </span>
          </div>
        }
      >
        <div class="td-tree">
          <Show when={hasEndpoints()}>
            <Show when={r()?.endpoints} fallback={<span class="td-ar" aria-hidden="true" />}>
              <Ctl>
                <button
                  type="button"
                  class="td-ar"
                  classList={{ open: isOpen(k) }}
                  tabindex="-1"
                  aria-label={isOpen(k) ? t('details.fl.collapse') : t('details.fl.expand')}
                  aria-expanded={isOpen(k)}
                  onClick={() => toggleOpen(k)}
                >
                  <Icon name="chevron-right" size={12} />
                </button>
              </Ctl>
            </Show>
          </Show>
          <span class="td-fname">{isSpecialTracker(k) ? <span class="td-sys">{trackerLabel(k)}</span> : k}</span>
        </div>
      </Show>
    )
  }
  const nextAnnounce = (k: string): string => {
    const s = announceIn(items[k]?.next_announce, now())
    return s === null ? '' : formatDuration(s, durationLabels())
  }

  const wide = (): Column<string>[] => {
    const cols: Column<string>[] = [
      { id: 'tier', label: t('details.tr.tier'), width: 56, align: 'right', muted: true, sortable: true, render: (k) => tierText(items[k]?.tier ?? '') },
      { id: 'url', label: t('details.tr.url'), width: 280, grow: true, sortable: true, render: urlCell, cellTitle: (k) => items[k]?.endpoint ?? k },
      { id: 'status', label: t('details.tr.status'), width: 100, sortable: true, render: status },
      { id: 'peers', label: t('details.tr.peers'), width: 64, align: 'right', muted: true, sortable: true, render: (k) => count(items[k]?.num_peers) },
      { id: 'seeds', label: t('details.tr.seeds'), width: 64, align: 'right', muted: true, sortable: true, render: (k) => count(items[k]?.num_seeds) },
      { id: 'leeches', label: t('details.tr.leeches'), width: 64, align: 'right', muted: true, sortable: true, render: (k) => count(items[k]?.num_leeches) },
      { id: 'downloaded', label: t('details.tr.downloaded'), width: 84, align: 'right', muted: true, sortable: true, render: (k) => count(items[k]?.num_downloaded) },
      { id: 'msg', label: t('details.tr.msg'), width: 240, sortable: true, render: (k) => items[k]?.msg ?? '', cellTitle: (k) => items[k]?.msg || undefined },
    ]
    if (hasNext()) cols.push({ id: 'next', label: t('details.tr.next_announce'), width: 96, align: 'right', muted: true, sortable: true, render: nextAnnounce })
    return cols
  }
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

  /** ← → open and close a tracker's endpoints; ← on an endpoint goes to its tracker. */
  const arrows = (e: KeyboardEvent): boolean => {
    const cur = ts.cursor()
    const r = cur === null ? undefined : items[cur]
    if (!r || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return false
    if (e.key === 'ArrowRight' && r.endpoint === undefined && r.endpoints > 0 && !isOpen(r.url)) toggleOpen(r.url, true)
    else if (e.key === 'ArrowLeft' && r.endpoint === undefined && isOpen(r.url)) toggleOpen(r.url, false)
    else if (e.key === 'ArrowLeft' && r.endpoint !== undefined) {
      ts.dispatch({ t: 'click', name: r.url })
      ts.reveal(r.url)
    } else return false
    return true
  }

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
        if (editable(k)) edit()
      }}
      dim={(k) => isSpecialTracker(k) && items[k]?.status === 0}
      onKeyDown={(e) => {
        if (e.key === 'Delete' || (e.key === 'Backspace' && e.metaKey)) void remove()
        else if (e.key === 'F2' || e.key === 'Enter') edit()
        else if (isModLetter(e, 'c')) copy()
        else if (e.key === 'Insert') add()
        else if (!arrows(e)) return false
        e.preventDefault()
        return true
      }}
    />
  )
}
