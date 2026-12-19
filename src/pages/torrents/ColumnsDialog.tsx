import { createMemo, For, Show } from 'solid-js'
import { t } from '~/i18n'
import { Button, IconButton } from '~/ui/Button'
import { Dialog, openModal } from '~/ui/Dialog'
import { Checkbox } from '~/ui/Field'
import { COLUMN_IDS, FIXED_COLUMN, moveColumn, toggleColumn, type ColumnId } from './columnLayout'
import type { TorrentColumn } from './columns'
import { columnLayout, setColumnLayout } from './prefs'

/**
 * 调整列顺序: every column with a box to show it and arrows to move the shown ones (the keyboard's way to do what a
 * header drag does). Changes apply at once.
 */
export function openColumnsDialog(columns: () => Record<ColumnId, TorrentColumn>, available: (id: ColumnId) => boolean): Promise<void> {
  return openModal<void>((done) => {
    const shown = () => columnLayout().visible
    const rows = createMemo(() => {
      const vis = shown()
      const hidden = COLUMN_IDS.filter((id) => !vis.includes(id) && available(id))
      return [...vis, ...hidden] as ColumnId[]
    })
    const move = (id: ColumnId, by: number) => {
      const i = shown().indexOf(id)
      setColumnLayout(moveColumn(columnLayout(), id, i + by))
      // Keep the focus on the arrow that was pressed, so it can be pressed again.
      queueMicrotask(() => document.querySelector<HTMLElement>(`[data-col="${id}"] .tp-ord-${by < 0 ? 'up' : 'down'}`)?.focus())
    }
    return (
      <Dialog open title={t('torrents.order_title')} width={380} onClose={() => done()} footer={<Button variant="primary" onClick={() => done()}>{t('common.ok')}</Button>}>
        <p class="tp-ord-hint">{t('torrents.order_hint')}</p>
        <ul class="tp-ord" role="list">
          <For each={rows()}>
            {(id) => {
              const on = () => shown().includes(id)
              const at = () => shown().indexOf(id)
              return (
                <li class="tp-ord-row" data-col={id}>
                  <Checkbox
                    checked={on()}
                    disabled={id === FIXED_COLUMN}
                    label={columns()[id].fullLabel}
                    onChange={() => setColumnLayout(toggleColumn(columnLayout(), id))}
                  />
                  <span class="sp" />
                  <Show when={on()}>
                    <IconButton
                      class="tp-ord-up"
                      icon="chevron-up"
                      variant="ghost"
                      label={t('torrents.move_up')}
                      aria-label={t('torrents.move_up_named', { name: columns()[id].fullLabel })}
                      disabled={at() <= 0}
                      onClick={() => move(id, -1)}
                    />
                    <IconButton
                      class="tp-ord-down"
                      icon="chevron-down"
                      variant="ghost"
                      label={t('torrents.move_down')}
                      aria-label={t('torrents.move_down_named', { name: columns()[id].fullLabel })}
                      disabled={at() >= shown().length - 1}
                      onClick={() => move(id, 1)}
                    />
                  </Show>
                </li>
              )
            }}
          </For>
        </ul>
      </Dialog>
    )
  })
}
