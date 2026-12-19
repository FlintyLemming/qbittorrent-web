import { createComputed, createMemo, Show } from 'solid-js'
import { createStore, reconcile } from 'solid-js/store'
import * as api from '~/api'
import { t } from '~/i18n'
import { reportError } from '~/lib/errors'
import { formatPercent, formatSize, formatSpeed } from '~/lib/format'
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
import {
  addPeersResult,
  emptyPeers,
  flagEmoji,
  isI2P,
  mergePeers,
  parsePeerList,
  peerText,
  shortI2P,
  sortPeers,
  type PeerRow,
  type PeerState,
} from './peers'
import { createPolled } from './poller'
import type { TabProps } from './slot'
import { createTableSel, isModLetter, sameList, shortcutLabel } from './tablesel'
import { TableView } from './TableView'
import { copyAndTell, pollable } from './util'

const NUMERIC = new Set(['progress', 'dl_speed', 'up_speed', 'downloaded', 'uploaded', 'relevance', 'contribution'])

/**
 * 用户: the connected peers from sync/torrentPeers (incremental by rid), with add, copy and ban. I2P peers (Web API 2.13+)
 * show their destination instead of an address and cannot be banned; a resolved host name (2.15.1+) follows the IP.
 */
export function PeersTab(props: TabProps) {
  // No cache: the next answer must start from rid 0, or the server's diff would be against a state we no longer hold.
  const polled = createPolled<PeerState>({
    hash: () => props.hash,
    allowed: pollable(() => props.hash),
    load: async (hash, signal, prev) => {
      const base = prev ?? emptyPeers()
      return mergePeers(base, await api.sync.torrentPeers(hash, base.rid, signal))
    },
  })
  const [items, setItems] = createStore<Record<string, PeerRow>>({})
  // Before the rows render, so a new row never shows a blank peer first.
  createComputed(() => setItems(reconcile(polled.data()?.peers ?? {})))
  const showFlags = () => !!polled.data()?.showFlags

  const layout = tableLayout('peers', (col) => NUMERIC.has(col))
  const order = createMemo(() => sortPeers(polled.data()?.peers ?? {}, layout.sort()), [], { equals: sameList })
  const ts = createTableSel(order)
  const addr = (k: string) => peerText(items[k], k)
  const chosen = createMemo(() => ts.keys().map(addr))
  /** The selected peers transfer/banPeers can ban: those with an IP address (not I2P ones). */
  const bannable = createMemo(() => ts.keys().filter((k) => !isI2P(items[k])).map(addr))
  // Web API 2.16 sends each peer's contribution.
  const hasContribution = createMemo(() => Object.values(polled.data()?.peers ?? {}).some((p) => p.contribution !== undefined))

  const add = () => {
    const hash = props.hash
    void inputDialog({
      title: t('details.pr.add_title'),
      label: t('details.pr.add_label'),
      hint: t('details.pr.add_hint'),
      placeholder: '203.0.113.7:6881',
      okText: t('common.add'),
      multiline: true,
      mono: true,
      validate: (text) => {
        const r = parsePeerList(text)
        if (r.bad.length) return t('details.pr.bad', { list: r.bad.slice(0, 3).join(', ') })
        return r.peers.length ? null : t('details.pr.bad', { list: text.trim() })
      },
      submit: async (text) => {
        const peers = parsePeerList(text).peers
        const r = addPeersResult(await api.torrents.addPeers([hash], peers), hash) ?? { added: peers.length, failed: 0 }
        if (!r.added) toast.error(t('details.pr.add_none'))
        else if (r.failed > 0) toast.info(t('details.pr.added_some', { n: r.added, failed: r.failed }))
        else toast.success(t('details.pr.added', { n: r.added }))
        if (props.hash === hash) await polled.refresh()
      },
    })
  }

  const copy = () => {
    if (chosen().length) void copyAndTell(chosen().join('\n'))
  }

  const ban = async () => {
    const peers = bannable()
    if (!peers.length) return
    const ok = await confirmDialog({
      title: t('details.pr.ban_title'),
      message: t('details.pr.ban_confirm', { n: peers.length }),
      okText: t('details.pr.ban_ok'),
      danger: true,
    })
    if (!ok) return
    try {
      await api.transfer.banPeers(peers)
      toast.success(t('details.pr.banned', { n: peers.length }))
      await polled.refresh()
      void syncNow()
    } catch (e) {
      reportError(e)
    }
  }

  const menuItems = (): MenuItem[] => [
    { id: 'add', label: t('details.pr.add'), icon: 'plus', onSelect: add },
    { id: 'copy', label: t('details.pr.copy'), icon: 'copy', shortcut: shortcutLabel('C'), disabled: !chosen().length, onSelect: copy },
    { separator: true },
    { id: 'ban', label: t('details.pr.ban'), danger: true, disabled: !bannable().length, onSelect: () => void ban() },
  ]

  props.slot.use(
    <>
      <Show when={!narrow()} fallback={<IconButton icon="plus" label={t('details.pr.add')} onClick={add} />}>
        <Button icon="plus" onClick={add}>
          {t('common.add')}
        </Button>
      </Show>
      <IconButton icon="copy" label={t('details.pr.copy')} disabled={!chosen().length} onClick={copy} />
      <GlyphButton glyph="ban" label={t('details.pr.ban')} disabled={!bannable().length} onClick={() => void ban()} />
    </>,
  )

  const flag = (k: string) => {
    const p = items[k]
    const code = p?.country_code ?? ''
    return (
      <span class="td-flag" title={p?.country || code.toUpperCase() || undefined}>
        {flagEmoji(code)}
      </span>
    )
  }
  /**
   * The address: the IP (with the port on a phone, which has no port column) and, when the server resolved one, the
   * host name; an I2P peer's destination, shortened.
   */
  const address = (k: string, withPort = false) => {
    const p = () => items[k]
    return (
      <Show when={!isI2P(p())} fallback={<span class="td-i2p">{shortI2P(p()?.i2p_dest ?? k)}</span>}>
        <span class="td-ip">{withPort ? addr(k) : p()?.ip || k}</span>
        <Show when={p()?.host_name}>
          <span class="td-host">{p()?.host_name}</span>
        </Show>
      </Show>
    )
  }
  const addressTitle = (k: string): string => {
    const p = items[k]
    return p?.host_name && !isI2P(p) ? `${addr(k)} (${p.host_name})` : addr(k)
  }
  const speeds = (k: string) => `↓ ${formatSpeed(items[k]?.dl_speed ?? 0)}  ↑ ${formatSpeed(items[k]?.up_speed ?? 0)}`

  const wide = (): Column<string>[] => {
    const cols: Column<string>[] = [
      { id: 'ip', label: t('details.pr.address'), width: 150, sortable: true, render: (k) => address(k), cellTitle: addressTitle },
      {
        id: 'port',
        label: t('details.pr.port'),
        width: 64,
        align: 'right',
        muted: true,
        sortable: true,
        render: (k) => (isI2P(items[k]) ? '' : String(items[k]?.port ?? '')),
      },
      { id: 'connection', label: t('details.pr.connection'), width: 80, sortable: true, render: (k) => items[k]?.connection ?? '' },
      {
        id: 'flags',
        label: t('details.pr.flags'),
        width: 72,
        sortable: true,
        class: 'td-mono',
        render: (k) => items[k]?.flags ?? '',
        cellTitle: (k) => items[k]?.flags_desc || undefined,
      },
      { id: 'client', label: t('details.pr.client'), width: 160, grow: true, sortable: true, render: (k) => items[k]?.client ?? '', cellTitle: (k) => items[k]?.client || undefined },
      { id: 'progress', label: t('details.pr.progress'), width: 72, align: 'right', muted: true, sortable: true, render: (k) => formatPercent(items[k]?.progress ?? 0) },
      { id: 'dl_speed', label: t('details.pr.dl_speed'), width: 96, align: 'right', muted: true, sortable: true, render: (k) => formatSpeed(items[k]?.dl_speed ?? 0) },
      { id: 'up_speed', label: t('details.pr.up_speed'), width: 96, align: 'right', muted: true, sortable: true, render: (k) => formatSpeed(items[k]?.up_speed ?? 0) },
      { id: 'downloaded', label: t('details.pr.downloaded'), width: 88, align: 'right', muted: true, sortable: true, render: (k) => formatSize(items[k]?.downloaded ?? 0) },
      { id: 'uploaded', label: t('details.pr.uploaded'), width: 88, align: 'right', muted: true, sortable: true, render: (k) => formatSize(items[k]?.uploaded ?? 0) },
      { id: 'relevance', label: t('details.pr.relevance'), width: 72, align: 'right', muted: true, sortable: true, render: (k) => formatPercent(items[k]?.relevance ?? 0) },
      {
        id: 'files',
        label: t('details.pr.files'),
        width: 200,
        sortable: true,
        // The files of the piece being downloaded, one per line.
        render: (k) => (items[k]?.files ?? '').replace(/\n/g, '; '),
        cellTitle: (k) => items[k]?.files || undefined,
      },
    ]
    if (hasContribution())
      cols.splice(cols.length - 1, 0, {
        id: 'contribution',
        label: t('details.pr.contribution'),
        width: 72,
        align: 'right',
        muted: true,
        sortable: true,
        render: (k) => formatPercent(items[k]?.contribution ?? 0),
      })
    // Countries only when the server resolves them (its "resolve peer countries" option).
    if (showFlags()) cols.unshift({ id: 'country', label: t('details.pr.country_short'), title: t('details.pr.country'), width: 56, align: 'center', sortable: true, render: flag })
    return cols
  }
  // A phone: flag, address and client; then progress and speeds.
  const stacked = (): Column<string>[] => [
    {
      id: 'ip',
      label: t('details.tab.peers'),
      width: 200,
      grow: true,
      sortable: true,
      render: (k) => (
        <div class="td-two">
          <div class="td-l1">
            <Show when={showFlags()}>{flag(k)}</Show>
            <span class="td-addr" title={addressTitle(k)}>
              {address(k, true)}
            </span>
            <span class="td-msg">{items[k]?.client}</span>
          </div>
          <div class="td-l2">
            <span>{formatPercent(items[k]?.progress ?? 0)}</span>
            <span>{speeds(k)}</span>
            <span>{items[k]?.connection}</span>
          </div>
        </div>
      ),
    },
  ]
  const columns = createMemo(() => (narrow() ? stacked() : wide()))

  // Built once per state: the table tests it before showing it, which would build it twice.
  const empty = createMemo(() => (polled.loading() ? <Spinner /> : t('details.pr.empty')))

  return (
    <TableView
      label={t('details.pr.label')}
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
      menuLabel={t('details.tab.peers')}
      onKeyDown={(e) => {
        if (isModLetter(e, 'c')) copy()
        else if (e.key === 'Insert') add()
        else return false
        e.preventDefault()
        return true
      }}
    />
  )
}
