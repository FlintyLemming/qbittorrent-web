import { createMemo, createSignal } from 'solid-js'
import type { LogEntry } from '~/api/types'
import { t } from '~/i18n'
import { persisted } from '~/state/persist'
import { narrow } from '~/state/viewport'
import type { Column } from '~/ui/DataTable'
import { LevelBadge, levelLabel } from './Badges'
import type { LogFeed } from './feed'
import { ALL_LEVELS, filterMain, levelOf, logTime, mainLine, needle, validMask } from './filter'
import { LevelChips } from './LevelChips'
import { LogView } from './LogView'

/** 常规日志: qBittorrent's execution log, filtered by level and text on the rows already fetched. */
export function MainLogView(props: { feed: LogFeed<LogEntry> }) {
  const [mask, setMask] = persisted<number>('log.levels', ALL_LEVELS, validMask)
  const [text, setText] = createSignal('')
  const result = createMemo(() => filterMain(props.feed.rows(), mask(), text()))

  const columns = createMemo((): Column<LogEntry>[] =>
    narrow()
      ? [
          {
            id: 'entry',
            label: t('log.col_entry'),
            width: 200,
            grow: true,
            class: 'lg-two',
            render: (e) => (
              <>
                <span class="lg-l1">
                  <LevelBadge type={e.type} />
                  <span class="lg-time">{logTime(e.timestamp)}</span>
                </span>
                <span class="lg-l2 lg-msg">{e.message}</span>
              </>
            ),
          },
        ]
      : [
          { id: 'time', label: t('log.col_time'), width: 168, muted: true, render: (e) => logTime(e.timestamp) },
          { id: 'type', label: t('log.col_type'), width: 84, render: (e) => <LevelBadge type={e.type} /> },
          {
            id: 'message',
            label: t('log.col_message'),
            width: 320,
            grow: true,
            class: 'lg-msg',
            render: (e) => e.message,
            cellTitle: (e) => e.message,
          },
        ],
  )

  return (
    <LogView
      kind="main"
      feed={props.feed}
      rows={result().rows}
      columns={columns()}
      label={t('log.view_main')}
      text={text()}
      onText={setText}
      placeholder={t('log.filter_main')}
      filtered={mask() !== ALL_LEVELS || needle(text()) !== ''}
      onClearFilter={() => {
        setMask(ALL_LEVELS)
        setText('')
      }}
      filters={<LevelChips mask={mask()} counts={result().counts} onChange={setMask} />}
      line={(e) => mainLine(e, levelLabel)}
      short={{ label: t('log.copy_message'), text: (e) => e.message }}
      emptyText={t('log.empty_main')}
      info={(e) => [`${logTime(e.timestamp)} · ${levelLabel(levelOf(e.type).key)}`, e.message]}
      rowClass={(e) => `lg-row ${levelOf(e.type).key}`}
    />
  )
}
