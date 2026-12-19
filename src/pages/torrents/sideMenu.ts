import { t } from '~/i18n'
import type { MenuItem } from '~/ui/Menu'
import {
  confirmDelete,
  confirmDeleteTags,
  confirmRemoveCategories,
  openCategoryDialog,
  openCreateTagDialog,
  startTorrents,
  stopTorrents,
} from './actions'

/** One sidebar entry: `value` null is 全部, '' the "none" entry, else a status filter, category, tag or tracker host. */
export interface SideEntry {
  kind: 'status' | 'category' | 'tag' | 'tracker'
  value: string | null
  /** What the entry shows (the sheet's title on touch screens). */
  label: string
}

export interface SideMenuContext {
  /** The torrents the entry stands for (whatever the other filters). */
  hashes: () => string[]
  /** Every category name, and whether subcategories are on (removing a parent removes those below it). */
  categories: readonly string[]
  subcategories: boolean
  unusedCategories: () => string[]
  unusedTags: () => string[]
}

function torrentItems(hashes: () => string[]): MenuItem[] {
  const none = hashes().length === 0
  return [
    { id: 'start', label: t('torrents.start_these'), icon: 'play', disabled: none, onSelect: () => void startTorrents(hashes()) },
    { id: 'stop', label: t('torrents.stop_these'), icon: 'pause', disabled: none, onSelect: () => void stopTorrents(hashes()) },
    { id: 'delete', label: t('torrents.delete_these'), icon: 'delete', danger: true, disabled: none, onSelect: () => void confirmDelete(hashes()) },
  ]
}

/** The menu of a sidebar entry (right-click, or its ⋯ button on touch screens), as qBittorrent's filter lists have. */
export function sideMenu(entry: SideEntry, c: SideMenuContext): MenuItem[] {
  const named = entry.value !== null && entry.value !== ''
  switch (entry.kind) {
    case 'category': {
      const name = entry.value ?? ''
      const real = named && c.categories.includes(name)
      // A parent shown only because of its subcategories is no category of its own: removing it removes those below.
      const removable = named ? c.categories.filter((n) => n === name || (c.subcategories && n.startsWith(name + '/'))) : []
      const unused = c.unusedCategories()
      return [
        { id: 'new', label: t('torrents.cat_new'), icon: 'plus', onSelect: () => void openCategoryDialog() },
        ...(real ? [{ id: 'edit', label: t('torrents.cat_edit'), icon: 'edit', onSelect: () => void openCategoryDialog(name) } satisfies MenuItem] : []),
        ...(removable.length
          ? [{ id: 'remove', label: t('torrents.cat_remove'), icon: 'delete', danger: true, onSelect: () => void confirmRemoveCategories(removable) } satisfies MenuItem]
          : []),
        { id: 'remove_unused', label: t('torrents.cat_remove_unused'), disabled: !unused.length, onSelect: () => void confirmRemoveCategories(unused) },
        { separator: true },
        ...torrentItems(c.hashes),
      ]
    }
    case 'tag': {
      const name = entry.value ?? ''
      const unused = c.unusedTags()
      return [
        { id: 'new', label: t('torrents.tag_new'), icon: 'plus', onSelect: () => void openCreateTagDialog() },
        ...(named ? [{ id: 'remove', label: t('torrents.tag_remove'), icon: 'delete', danger: true, onSelect: () => void confirmDeleteTags([name]) } satisfies MenuItem] : []),
        { id: 'remove_unused', label: t('torrents.tag_remove_unused'), disabled: !unused.length, onSelect: () => void confirmDeleteTags(unused) },
        { separator: true },
        ...torrentItems(c.hashes),
      ]
    }
    default:
      return torrentItems(c.hashes)
  }
}
