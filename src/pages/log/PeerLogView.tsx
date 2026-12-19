import { createMemo, createSignal } from 'solid-js'
import type { PeerLogEntry } from '~/api/types'
import { t } from '~/i18n'
import { narrow } from '~/state/viewport'
import type { Column } from '~/ui/DataTable'
import { PeerBadge, peerStatusLabel } from './Badges'
import type { LogFeed } from './feed'
import { filterPeers, logTime, needle, peerLine } from './filter'
import { LogView } from './LogView'

/** A reason, or a muted note that the server gave none (a ban by hand has none). */
const reason = (r: PeerLogEntry) => r.reason || <span class="lg-none">{t('log.no_reason')}</span>

/** 封禁 IP: peers the IP filter blocked or that were banned, with the reason. */
export function PeerLogView(props: { feed: LogFeed<PeerLogEntry> }) {
  const [text, setText] = createSignal('')
  const rows = createMemo(() => filterPeers(props.feed.rows(), text()))

  const columns = createMemo((): Column<PeerLogEntry>[] =>
    narrow()
      ? [
          {
            id: 'entry',
            label: t('log.col_entry'),
            width: 200,
            grow: true,
            class: 'lg-two',
            render: (r) => (
              <>
                <span class="lg-l1">
                  <PeerBadge blocked={r.blocked} />
                  <span class="lg-time">{logTime(r.timestamp)}</span>
                </span>
                <span class="lg-l2">
                  <span class="lg-ip">{r.ip}</span>
                  {r.reason ? ` · ${r.reason}` : ''}
                </span>
              </>
            ),
          },
        ]
      : [
          { id: 'time', label: t('log.col_time'), width: 168, muted: true, render: (r) => logTime(r.timestamp) },
          { id: 'ip', label: t('log.col_ip'), width: 260, class: 'lg-ip', render: (r) => r.ip, cellTitle: (r) => r.ip },
          { id: 'status', label: t('log.col_status'), width: 96, render: (r) => <PeerBadge blocked={r.blocked} /> },
          { id: 'reason', label: t('log.col_reason'), width: 240, grow: true, render: reason, cellTitle: (r) => r.reason || undefined },
        ],
  )

  return (
    <LogView
      kind="peers"
      feed={props.feed}
      rows={rows()}
      columns={columns()}
      label={t('log.view_peers')}
      text={text()}
      onText={setText}
      placeholder={t('log.filter_peers')}
      filtered={needle(text()) !== ''}
      onClearFilter={() => setText('')}
      line={(r) => peerLine(r, peerStatusLabel)}
      short={{ label: t('log.copy_ip'), text: (r) => r.ip }}
      emptyText={t('log.empty_peers')}
      info={(r) => [`${logTime(r.timestamp)} · ${peerStatusLabel(r.blocked)}`, r.reason ? `${r.ip} · ${r.reason}` : r.ip]}
    />
  )
}
