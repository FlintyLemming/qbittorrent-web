import { t } from '~/i18n'
import type { SortState } from '~/ui/DataTable'
import type { MenuItem } from '~/ui/Menu'
import { confirmDelete, startTorrents, stopTorrents, torrentMenu } from './actions'
import { COLUMN_IDS, FIXED_COLUMN, type ColumnId } from './columnLayout'
import type { TorrentColumn } from './columns'
import { shortcutLabel } from './keys'

/** The list's keys for the menu's entries (keys.ts), shown beside them unless the entry names its own. */
const SHORTCUTS: Record<string, () => string> = {
  delete: () => 'Del',
  rename: () => 'F2',
  copy_name: () => shortcutLabel('C'),
}

const withShortcuts = (items: MenuItem[]): MenuItem[] =>
  items.map((it) => ('separator' in it || it.shortcut || !SHORTCUTS[it.id] ? it : { ...it, shortcut: SHORTCUTS[it.id]!() }))

/**
 * The selection's menu (right-click, 更多, a phone's sheet) is the actions part's `torrentMenu`; should it offer nothing
 * the basic three still work.
 */
export function selectionMenu(hashes: string[]): MenuItem[] {
  if (!hashes.length) return []
  const items = torrentMenu(hashes)
  if (items.length) return withShortcuts(items)
  return withShortcuts([
    { id: 'start', label: t('torrents.start'), icon: 'play', onSelect: () => void startTorrents(hashes) },
    { id: 'stop', label: t('torrents.stop'), icon: 'pause', onSelect: () => void stopTorrents(hashes) },
    { separator: true },
    { id: 'delete', label: t('torrents.delete'), icon: 'delete', danger: true, onSelect: () => void confirmDelete(hashes) },
  ])
}

/** The rename entry of the actions part's menu, for F2: only for a single torrent, and only when it is offered. */
export function renameEntry(hashes: string[]): (() => void) | null {
  if (hashes.length !== 1) return null
  const it = torrentMenu(hashes).find((x) => !('separator' in x) && x.id === 'rename')
  return it && !('separator' in it) && !it.disabled && it.onSelect ? it.onSelect : null
}

/** A phone's tap on a row: its name (in full), 查看详情, then its actions. */
export function rowSheet(hash: string, name: string, openDetails: () => void): MenuItem[] {
  return [
    { id: 'name', label: name, info: true },
    { id: 'details', label: t('torrents.open_details'), icon: 'info', onSelect: openDetails },
    { separator: true },
    ...selectionMenu([hash]),
  ]
}

/** The column chooser: a check per column (名称 stays), then 调整列顺序… and 恢复默认. */
export function columnMenu(o: {
  columns: Record<ColumnId, TorrentColumn>
  visible: readonly string[]
  available: (id: ColumnId) => boolean
  onToggle: (id: ColumnId) => void
  onOrder: () => void
  onReset: () => void
}): MenuItem[] {
  const items: MenuItem[] = COLUMN_IDS.filter((id) => id !== FIXED_COLUMN && o.available(id)).map((id) => ({
    id,
    label: o.columns[id].fullLabel,
    checked: o.visible.includes(id),
    onSelect: () => o.onToggle(id),
  }))
  return [
    ...items,
    { separator: true },
    { id: 'order', label: t('torrents.columns_order'), icon: 'columns', onSelect: o.onOrder },
    { id: 'reset', label: t('torrents.columns_reset'), icon: 'refresh', onSelect: o.onReset },
  ]
}

/** Columns a phone can sort by (its rows show no headers but the name's). */
export const PHONE_SORTS: ColumnId[] = ['name', 'added_on', 'size', 'progress', 'state', 'dlspeed', 'upspeed', 'eta', 'ratio', 'completion_on']

export function sortMenu(o: { columns: Record<ColumnId, TorrentColumn>; sort: SortState; onSort: (s: SortState) => void }): MenuItem[] {
  return [
    ...PHONE_SORTS.map(
      (id): MenuItem => ({
        id,
        label: o.columns[id].fullLabel,
        checked: o.sort.col === id,
        radio: true,
        onSelect: () => o.onSort({ col: id, desc: o.sort.col === id ? o.sort.desc : !!o.columns[id].descFirst }),
      }),
    ),
    { separator: true },
    { id: 'desc', label: t('torrents.sort_desc'), checked: o.sort.desc, onSelect: () => o.onSort({ ...o.sort, desc: !o.sort.desc }) },
  ]
}
