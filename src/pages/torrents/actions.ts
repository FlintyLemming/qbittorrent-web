/**
 * Every change to torrents: the context menu (also the toolbar's "More"), the dialogs behind it, and the category, tag
 * and speed-limit actions of the side panel and status bar. Each one calls the API, then syncNow() so the live list
 * shows the result; failures become a toast (dialogs keep failures on screen, with what was typed). The dialogs load on
 * first use, so pages that only link here (RSS, search) stay small.
 */
import { modShortcut } from '~/lib/keys'
import * as torrentsApi from '~/api/torrents'
import * as transferApi from '~/api/transfer'
import type { Torrent } from '~/api/types'
import { apiAtLeast } from '~/api/version'
import { t } from '~/i18n'
import { copyText } from '~/lib/copytext'
import { reportError } from '~/lib/errors'
import { otherSavePaths } from '~/lib/paths'
import { splitTagInput, tagList as torrentTags, validTagName } from '~/lib/torrent'
import { pref } from '~/state/qbprefs'
import { subcategoriesOn, sync, syncNow, torrentByHash } from '~/state/sync'
import { confirmDialog } from '~/ui/Dialog'
import type { MenuItem } from '~/ui/Menu'
import { toast } from '~/ui/Toast'
import { act } from './dialogs/errors'
import { commonValue, limitsModeOf, shareActionOf, shareFormOf } from './dialogs/limits'
import { pushRecentPath } from './dialogs/recent'
import { hasMetadata, selectionFlags, toggleTargets } from './dialogs/selection'

export interface AddDialogInput {
  /** Pre-filled links (pasted or dropped text). */
  urls?: string
  /** Dropped or picked .torrent files. */
  files?: File[]
}

/**
 * Loads a dialog's module; null (said in a toast) when it cannot be fetched, as after the server's WebUI files changed
 * under an open page.
 */
async function lazy<T>(load: () => Promise<T>): Promise<T | null> {
  try {
    return await load()
  } catch (e) {
    reportError(e)
    return null
  }
}

/** The torrents of `hashes` the live list still has (a selection can outlive a torrent). */
const live = (hashes: readonly string[]): Torrent[] => hashes.map((h) => torrentByHash(h)).filter((x): x is Torrent => !!x)
const namesOf = (list: readonly Torrent[]): string[] => list.map((x) => x.name || x.hash)
const hashesOf = (list: readonly Torrent[]): string[] => list.map((x) => x.hash)

// ---- Adding ----

/** The add-torrent dialog (links and/or files, with all add options). */
export async function openAddDialog(input: AddDialogInput = {}): Promise<void> {
  const mod = await lazy(() => import('./dialogs/AddDialog'))
  if (!mod) return
  const { addOutcomeMessage, addTorrentDialog, feedOpenAddDialog } = mod
  // Already open (a second drop or paste): what came in joins it.
  if (feedOpenAddDialog(input)) return
  const outcome = await addTorrentDialog(input)
  if (!outcome) return
  // Web API 2.14+ says how many went in, how many are still being fetched and how many were refused.
  const msg = addOutcomeMessage(outcome)
  toast[msg.tone](msg.text)
  await syncNow()
}

// ---- Start, stop, delete ----

export async function startTorrents(hashes: string[]): Promise<void> {
  if (hashes.length) await act(() => torrentsApi.start(hashes))
}

export async function stopTorrents(hashes: string[]): Promise<void> {
  if (hashes.length) await act(() => torrentsApi.stop(hashes))
}

/** Asks (with "also delete files") and deletes. */
export async function confirmDelete(hashes: string[]): Promise<void> {
  const list = live(hashes)
  if (!list.length) return
  // qBittorrent 5.3's "confirm torrent deletion" off: removed at once, files kept, as its own WebUI does.
  if (pref<boolean>('confirm_torrent_deletion', true) === false) {
    await act(() => torrentsApi.remove(hashesOf(list), false))
    return
  }
  const mod = await lazy(() => import('./dialogs/DeleteDialog'))
  if (!mod) return
  const { deleteDialog } = mod
  const choice = await deleteDialog(namesOf(list))
  if (!choice) return
  await act(() => torrentsApi.remove(hashesOf(list), choice.deleteFiles))
}

export async function setForceStart(hashes: string[], value: boolean): Promise<void> {
  if (hashes.length) await act(() => torrentsApi.setForceStart(hashes, value))
}

// ---- Location, name, category, tags ----

/** Moves the torrents' files (torrents/setLocation). */
export async function openLocationDialog(hashes: string[]): Promise<void> {
  const list = live(hashes)
  if (!list.length) return
  const mod = await lazy(() => import('./dialogs/LocationDialog'))
  if (!mod) return
  const { locationDialog } = mod
  const ids = hashesOf(list)
  const ok = await locationDialog({
    names: namesOf(list),
    initial: commonValue(list.map((x) => x.save_path ?? '')) ?? list[0]!.save_path ?? '',
    anyAuto: list.some((x) => x.auto_tmm),
    submit: (path) => torrentsApi.setLocation(ids, path).then(() => {}),
  })
  if (ok) await syncNow()
}

/** Moves the torrents' files to `path` at once (a folder of the location submenu); as the dialog, it becomes a recent path. */
export async function moveTorrents(hashes: string[], path: string): Promise<void> {
  const list = live(hashes)
  if (!list.length) return
  if (await act(() => torrentsApi.setLocation(hashesOf(list), path))) pushRecentPath(path)
}

/**
 * The location submenu: every other folder the list's torrents are saved in (the selection's own left out when it has
 * one), then 自定义… for the dialog.
 */
export function locationMenu(hashes: string[]): MenuItem[] {
  const list = live(hashes)
  const ids = hashesOf(list)
  const folders = otherSavePaths(
    Object.values(sync.torrents).map((x) => x.save_path ?? ''),
    list.map((x) => x.save_path ?? ''),
  )
  return [
    ...folders.map((p): MenuItem => ({ id: `location:${p}`, label: p, icon: 'folder', onSelect: () => void moveTorrents(ids, p) })),
    ...(folders.length ? [SEP] : []),
    { id: 'location_custom', label: t('actions.location_custom'), icon: 'edit', onSelect: () => void openLocationDialog(ids) },
  ]
}

/** Renames one torrent (its name in qBittorrent, not its files). */
export async function openRenameDialog(hash: string): Promise<void> {
  const tor = torrentByHash(hash)
  if (!tor) return
  const mod = await lazy(() => import('./dialogs/TextDialog'))
  if (!mod) return
  const { textDialog } = mod
  const name = await textDialog({
    title: t('actions.rename_title'),
    label: t('common.new_name'),
    initial: tor.name,
    submit: (v) => torrentsApi.rename(hash, v).then(() => {}),
  })
  if (name !== null) await syncNow()
}

export async function openSetCategoryDialog(hashes: string[]): Promise<void> {
  const list = live(hashes)
  if (!list.length) return
  const mod = await lazy(() => import('./dialogs/CategoryDialogs'))
  if (!mod) return
  const { setCategoryDialog } = mod
  const ids = hashesOf(list)
  const ok = await setCategoryDialog({
    names: namesOf(list),
    current: commonValue(list.map((x) => x.category ?? '')),
    anyAuto: list.some((x) => x.auto_tmm),
    submit: (category) => torrentsApi.setCategory(ids, category).then(() => {}),
  })
  if (ok) await syncNow()
}

/** Puts the torrents in `category` ('' = none) at once, without a dialog (drag and drop, quick menus). */
export async function setCategory(hashes: string[], category: string): Promise<void> {
  if (hashes.length) await act(() => torrentsApi.setCategory(hashes, category))
}

export async function openTagsDialog(hashes: string[]): Promise<void> {
  const list = live(hashes)
  if (!list.length) return
  const mod = await lazy(() => import('./dialogs/TagsDialog'))
  if (!mod) return
  const { tagsDialog } = mod
  const ids = hashesOf(list)
  const ok = await tagsDialog({
    names: namesOf(list),
    tagLists: list.map((x) => torrentTags(x.tags)),
    submit: async ({ add, remove, created }) => {
      if (created.length) await torrentsApi.createTags(created)
      if (add.length) await torrentsApi.addTags(ids, add)
      // Never with an empty list: torrents/removeTags without tags removes every tag.
      if (remove.length) await torrentsApi.removeTags(ids, remove)
    },
  })
  if (ok) await syncNow()
}

// ---- Limits ----

/** One direction's speed limit of the torrents. */
export async function openTorrentLimitDialog(hashes: string[], dir: 'dl' | 'ul'): Promise<void> {
  const list = live(hashes)
  if (!list.length) return
  const mod = await lazy(() => import('./dialogs/LimitDialogs'))
  if (!mod) return
  const { torrentLimitDialog } = mod
  const ids = hashesOf(list)
  const field = dir === 'dl' ? 'dl_limit' : 'up_limit'
  const ok = await torrentLimitDialog({
    dir,
    names: namesOf(list),
    initial: commonValue(list.map((x) => Math.max(0, x[field] ?? 0))),
    load: async () => {
      const map = await (dir === 'dl' ? torrentsApi.downloadLimits(ids) : torrentsApi.uploadLimits(ids))
      return commonValue(ids.map((h) => Math.max(0, map[h] ?? 0)))
    },
    global: dir === 'dl' ? sync.server.dl_rate_limit : sync.server.up_rate_limit,
    submit: (bytes) => (dir === 'dl' ? torrentsApi.setDownloadLimit(ids, bytes) : torrentsApi.setUploadLimit(ids, bytes)).then(() => {}),
  })
  if (ok) await syncNow()
}

export async function openShareLimitsDialog(hashes: string[]): Promise<void> {
  const list = live(hashes)
  if (!list.length) return
  const mod = await lazy(() => import('./dialogs/ShareDialog'))
  if (!mod) return
  const { shareLimitsDialog } = mod
  const ids = hashesOf(list)
  const ratio = commonValue(list.map((x) => x.ratio_limit))
  const seed = commonValue(list.map((x) => x.seeding_time_limit))
  const inactive = commonValue(list.map((x) => x.inactive_seeding_time_limit ?? -2))
  // API 2.12 added what happens when a limit is reached, 2.15.3 whether any or all of them must be: each starts as the
  // torrents have it, so that it is sent back unchanged with new limits (setShareLimits requires both from then on).
  const withAction = apiAtLeast('2.12.0')
  const withMode = apiAtLeast('2.15.3')
  const action = withAction ? commonValue(list.map((x) => shareActionOf(x.share_limit_action))) : undefined
  const limitsMode = withMode ? commonValue(list.map((x) => limitsModeOf(x.share_limits_mode))) : undefined
  const ok = await shareLimitsDialog({
    names: namesOf(list),
    // Torrents with different limits start from "global" (and "default"), as qBittorrent's dialog does.
    form: shareFormOf(ratio ?? -2, seed ?? -2, inactive ?? -2, { action, limitsMode }),
    inactive: apiAtLeast('2.9.2'),
    action: withAction,
    limitsMode: withMode,
    submit: (l) =>
      torrentsApi
        .setShareLimits(ids, l.ratioLimit, l.seedingTimeLimit, l.inactiveSeedingTimeLimit, { action: l.action, mode: l.limitsMode })
        .then(() => {}),
  })
  if (ok) await syncNow()
}

/** Global speed limits (status bar). */
export async function openGlobalLimitDialog(dir: 'dl' | 'ul'): Promise<void> {
  const mod = await lazy(() => import('./dialogs/LimitDialogs'))
  if (!mod) return
  const { globalLimitDialog } = mod
  if (await globalLimitDialog(dir)) await syncNow()
}

export async function toggleAltSpeed(): Promise<void> {
  const wasOn = sync.server.use_alt_speed_limits
  if (await act(() => transferApi.toggleSpeedLimitsMode())) toast.info(wasOn ? t('actions.alt_off') : t('actions.alt_on'))
}

// ---- Settings that are on or off ----

/** Automatic management on or off; turning it on may move files, so it asks first (as qBittorrent does). */
export async function setAutoManagement(hashes: string[], enable: boolean): Promise<void> {
  if (!hashes.length) return
  if (enable) {
    const ok = await confirmDialog({ title: t('actions.auto_tmm_title'), message: t('actions.auto_tmm_confirm', { n: hashes.length }), okText: t('actions.enable') })
    if (!ok) return
  }
  await act(() => torrentsApi.setAutoManagement(hashes, enable))
}

/** Sequential download / first and last pieces first, set to `on` for every torrent (the API only flips each one). */
export async function setDownloadOrder(hashes: string[], key: 'seq_dl' | 'f_l_piece_prio', on: boolean): Promise<void> {
  const flip = toggleTargets(live(hashes), key, on)
  if (!flip.length) return
  await act(() => (key === 'seq_dl' ? torrentsApi.toggleSequentialDownload(flip) : torrentsApi.toggleFirstLastPiecePrio(flip)))
}

export async function setSuperSeeding(hashes: string[], on: boolean): Promise<void> {
  if (hashes.length) await act(() => torrentsApi.setSuperSeeding(hashes, on))
}

/** Rechecks the torrents, asking first unless the server's "confirm torrent recheck" preference is off. */
export async function recheckTorrents(hashes: string[]): Promise<void> {
  if (!hashes.length) return
  if (pref('confirm_torrent_recheck', true)) {
    const ok = await confirmDialog({ title: t('actions.recheck_title'), message: t('actions.recheck_confirm', { n: hashes.length }), okText: t('actions.recheck_ok') })
    if (!ok) return
  }
  await act(() => torrentsApi.recheck(hashes))
}

export async function reannounceTorrents(hashes: string[]): Promise<void> {
  if (hashes.length && (await act(() => torrentsApi.reannounce(hashes)))) toast.success(t('actions.reannounced'))
}

export type QueueMove = 'top' | 'up' | 'down' | 'bottom'

export async function moveInQueue(hashes: string[], move: QueueMove): Promise<void> {
  if (!hashes.length) return
  const call = { top: torrentsApi.topPrio, up: torrentsApi.increasePrio, down: torrentsApi.decreasePrio, bottom: torrentsApi.bottomPrio }[move]
  await act(() => call(hashes))
}

// ---- Copy and export ----

export type CopyField = 'name' | 'hash_v1' | 'hash_v2' | 'magnet'

/** The field of each torrent, one per line (empty values left out). */
export function copyValues(list: readonly Torrent[], field: CopyField): string[] {
  const pick: Record<CopyField, (x: Torrent) => string | undefined> = {
    name: (x) => x.name,
    hash_v1: (x) => x.infohash_v1 || (x.infohash_v2 ? undefined : x.hash),
    hash_v2: (x) => x.infohash_v2,
    magnet: (x) => x.magnet_uri,
  }
  return list.map(pick[field]).filter((v): v is string => !!v)
}

export async function copyTorrentField(hashes: string[], field: CopyField): Promise<void> {
  const values = copyValues(live(hashes), field)
  if (!values.length) return
  if (await copyText(values.join('\n'))) toast.success(t('common.copied'))
  else toast.error(t('common.copy_failed'))
}

/** Saves each torrent's .torrent file (those with metadata) through the browser. */
export async function exportTorrents(hashes: string[]): Promise<void> {
  const list = live(hashes).filter(hasMetadata)
  if (!list.length) return
  const mod = await lazy(() => import('./dialogs/download'))
  if (!mod) return
  const { safeFileName, saveBlob } = mod
  for (const [i, tor] of list.entries()) {
    // Spaced out: browsers hold back a burst of downloads started by one click.
    if (i > 0) await new Promise((r) => setTimeout(r, 250))
    try {
      saveBlob(await torrentsApi.exportTorrent(tor.hash), `${safeFileName(tor.name, tor.hash)}.torrent`)
    } catch (e) {
      reportError(e)
      return
    }
  }
}

// ---- The menu ----

const SEP: MenuItem = { separator: true }

/** "⌘C" on Apple systems, "Ctrl+C" elsewhere: the hint for a Ctrl/⌘ shortcut of the torrent list. */
export { modShortcut }

/** The full context menu for a selection (also the toolbar's "More" menu). Empty when none of the torrents is left. */
export function torrentMenu(hashes: string[]): MenuItem[] {
  const list = live(hashes)
  if (!list.length) return []
  const ids = hashesOf(list)
  const f = selectionFlags(list)
  const single = f.count === 1
  // No heading row: a phone's sheet gets its own from the caller (the torrents page puts the name at its top).
  const items: MenuItem[] = [
    { id: 'start', label: t('actions.start'), icon: 'play', disabled: !f.anyStopped && !f.anyForced && !f.anyErrored, onSelect: () => void startTorrents(ids) },
    { id: 'stop', label: t('actions.stop'), icon: 'pause', disabled: f.allStopped, onSelect: () => void stopTorrents(ids) },
    { id: 'force', label: t('actions.force_start'), checked: f.allForced, onSelect: () => void setForceStart(ids, !f.allForced) },
    SEP,
    { id: 'delete', label: t('actions.delete'), icon: 'delete', danger: true, shortcut: 'Del', onSelect: () => void confirmDelete(ids) },
    SEP,
    { id: 'location', label: t('actions.set_location'), icon: 'move', submenu: locationMenu(ids) },
    { id: 'rename', label: t('actions.rename'), icon: 'edit', shortcut: 'F2', disabled: !single, onSelect: () => void openRenameDialog(ids[0]!) },
    { id: 'category', label: t('actions.set_category'), icon: 'folder', onSelect: () => void openSetCategoryDialog(ids) },
    { id: 'tags', label: t('actions.set_tags'), icon: 'tag', onSelect: () => void openTagsDialog(ids) },
    SEP,
    { id: 'auto_tmm', label: t('actions.auto_tmm'), checked: f.allAuto, onSelect: () => void setAutoManagement(ids, !f.allAuto) },
    { id: 'dl_limit', label: t('actions.limit_dl'), icon: 'download', onSelect: () => void openTorrentLimitDialog(ids, 'dl') },
    { id: 'ul_limit', label: t('actions.limit_ul'), icon: 'upload', onSelect: () => void openTorrentLimitDialog(ids, 'ul') },
    { id: 'share', label: t('actions.limit_share'), icon: 'gauge', onSelect: () => void openShareLimitsDialog(ids) },
    SEP,
  ]
  // As qBittorrent's menu: super seeding once everything is downloaded, the download-order options before.
  if (f.allComplete) {
    items.push({ id: 'super', label: t('actions.super_seeding'), checked: f.allSuperSeeding, onSelect: () => void setSuperSeeding(ids, !f.allSuperSeeding) })
  } else {
    items.push(
      { id: 'seq', label: t('actions.sequential'), checked: f.allSequential, onSelect: () => void setDownloadOrder(ids, 'seq_dl', !f.allSequential) },
      { id: 'flp', label: t('actions.first_last'), checked: f.allFirstLast, onSelect: () => void setDownloadOrder(ids, 'f_l_piece_prio', !f.allFirstLast) },
    )
  }
  items.push(
    SEP,
    { id: 'recheck', label: t('actions.recheck'), icon: 'check-circle', onSelect: () => void recheckTorrents(ids) },
    { id: 'reannounce', label: t('actions.reannounce'), icon: 'refresh', onSelect: () => void reannounceTorrents(ids) },
  )
  if (sync.server.queueing) {
    items.push(
      SEP,
      { id: 'queue_top', label: t('actions.queue_top'), icon: 'top', onSelect: () => void moveInQueue(ids, 'top') },
      { id: 'queue_up', label: t('actions.queue_up'), icon: 'up', onSelect: () => void moveInQueue(ids, 'up') },
      { id: 'queue_down', label: t('actions.queue_down'), icon: 'down', onSelect: () => void moveInQueue(ids, 'down') },
      { id: 'queue_bottom', label: t('actions.queue_bottom'), icon: 'bottom', onSelect: () => void moveInQueue(ids, 'bottom') },
    )
  }
  items.push(
    SEP,
    { id: 'copy_name', label: t('actions.copy_name'), icon: 'copy', shortcut: modShortcut('C'), onSelect: () => void copyTorrentField(ids, 'name') },
    { id: 'copy_hash', label: f.anyV2 ? t('actions.copy_hash_v1') : t('actions.copy_hash'), icon: 'hash', disabled: !copyValues(list, 'hash_v1').length, onSelect: () => void copyTorrentField(ids, 'hash_v1') },
  )
  if (f.anyV2) items.push({ id: 'copy_hash_v2', label: t('actions.copy_hash_v2'), icon: 'hash', onSelect: () => void copyTorrentField(ids, 'hash_v2') })
  items.push(
    { id: 'copy_magnet', label: t('actions.copy_magnet'), icon: 'magnet', onSelect: () => void copyTorrentField(ids, 'magnet') },
    { id: 'export', label: t('actions.export'), icon: 'file', disabled: !f.anyMetadata, onSelect: () => void exportTorrents(ids) },
  )
  return items
}

// ---- Categories and tags (side panel) ----

/** Creates a category, or edits `name` (save path, download path). */
export async function openCategoryDialog(name?: string): Promise<void> {
  const mod = await lazy(() => import('./dialogs/CategoryDialogs'))
  if (!mod) return
  const { categoryEditDialog } = mod
  await categoryEditDialog(name === undefined ? {} : { name })
}

/** Creates a subcategory of `parent` ("parent/…"). */
export async function openSubcategoryDialog(parent: string): Promise<void> {
  const mod = await lazy(() => import('./dialogs/CategoryDialogs'))
  if (!mod) return
  const { categoryEditDialog } = mod
  await categoryEditDialog({ parent })
}

export async function confirmRemoveCategories(names: string[]): Promise<void> {
  if (!names.length) return
  // With subcategories on, qBittorrent removes a category's subcategories with it: say so.
  const subs = subcategoriesOn() && Object.keys(sync.categories).some((c) => names.some((n) => c.startsWith(n + '/')))
  const message = names.length === 1 ? t('actions.remove_category_one', { name: names[0]! }) : t('actions.remove_category_many', { n: names.length })
  const ok = await confirmDialog({
    title: t('actions.remove_category_title'),
    message: subs ? `${message}${t('actions.remove_category_subs')}` : message,
    okText: t('common.remove'),
    danger: true,
  })
  if (ok) await act(() => torrentsApi.removeCategories(names))
}

/** New tags (comma-separated, as qBittorrent's "Add tags" dialog takes them). */
export async function openCreateTagDialog(): Promise<void> {
  const mod = await lazy(() => import('./dialogs/TextDialog'))
  if (!mod) return
  const { textDialog } = mod
  const value = await textDialog({
    title: t('actions.new_tag_title'),
    label: t('actions.new_tag_label'),
    hint: t('actions.new_tag_hint'),
    okText: t('actions.create'),
    validate: (v) => (splitTagInput(v).every(validTagName) && splitTagInput(v).length ? null : t('actions.bad_tag')),
    submit: (v) => torrentsApi.createTags(splitTagInput(v)).then(() => {}),
  })
  if (value !== null) await syncNow()
}

export async function confirmDeleteTags(names: string[]): Promise<void> {
  if (!names.length) return
  const ok = await confirmDialog({
    title: t('actions.delete_tag_title'),
    message: names.length === 1 ? t('actions.delete_tag_one', { name: names[0]! }) : t('actions.delete_tag_many', { n: names.length }),
    okText: t('actions.delete_ok'),
    danger: true,
  })
  if (ok) await act(() => torrentsApi.deleteTags(names))
}
