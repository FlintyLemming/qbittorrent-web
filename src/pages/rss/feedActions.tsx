import { createSignal, Show, type JSX } from 'solid-js'
import * as rssApi from '~/api/rss'
import { apiAtLeast } from '~/api/version'
import { t } from '~/i18n'
import { copyText } from '~/lib/copytext'
import { reportError } from '~/lib/errors'
import { openAddDialog } from '~/pages/torrents/actions'
import { confirmDialog, createSubmit, Dialog, DialogFoot, openModal, promptDialog } from '~/ui/Dialog'
import { Select, TextInput } from '~/ui/Field'
import type { MenuItem } from '~/ui/Menu'
import { toast } from '~/ui/Toast'
import type { FeedsStore } from './feedsStore'
import {
  downloadUrl,
  findNode,
  folderPaths,
  joinPath,
  moveTargets,
  pageUrl,
  parentPath,
  SEP,
  UNREAD,
  validName,
  type ArticleRow,
  type FolderNode,
  type TreeNode,
} from './model'

/** What the feed actions need from the page: the data, and the selection to keep pointing at the right item. */
export interface FeedCtx {
  store: FeedsStore
  selected: () => string
  select: (path: string) => void
  /** An item was renamed or moved: the selection and the collapsed folders follow it. */
  moved: (from: string, to: string) => void
}

/** API 2.9.1 (4.6) added rss/setFeedURL. */
export const canEditUrl = (): boolean => apiAtLeast('2.9.1')

export const folderLabel = (path: string): string => (path === '' ? t('rss.root_folder') : path.split(SEP).join(' / '))

const node = (ctx: FeedCtx, path: string): TreeNode | undefined => {
  const root = ctx.store.root()
  return root && path !== UNREAD ? findNode(root, path) : undefined
}

/** Where a new feed or folder goes: into the selected folder, or beside the selected feed. */
export function targetFolder(ctx: FeedCtx): string {
  const n = node(ctx, ctx.selected())
  return !n ? '' : n.kind === 'folder' ? n.path : parentPath(n.path)
}

/** Names of the root's top-level items: "all feeds" for actions the API takes per item. */
const topLevel = (root: FolderNode | null): string[] => root?.children.map((c) => c.path) ?? []

// ---- Dialogs ----

/**
 * A dialog whose OK sends `submit`: busy while it runs, and a refusal shown in its footer, so nothing chosen is lost.
 * `problem` is what is wrong with the form as it stands (shown in the same place while OK is off).
 */
function FormDialog(props: {
  title: string
  okText: string
  okDisabled?: boolean
  problem?: string | null
  submit: () => Promise<void>
  done: (ok: boolean) => void
  children: JSX.Element
}) {
  const send = createSubmit(() => props.submit(), () => props.done(true))
  const ok = () => {
    if (!props.okDisabled) void send.submit()
  }
  // A change to the form makes the last refusal stale.
  const edited = () => send.setError('')
  return (
    <Dialog
      open
      title={props.title}
      width={460}
      onClose={() => props.done(false)}
      onConfirm={ok}
      footer={
        <DialogFoot
          error={props.problem || send.error()}
          busy={send.busy()}
          okText={props.okText}
          okDisabled={props.okDisabled}
          onCancel={() => props.done(false)}
          onOk={ok}
        />
      }
    >
      <div class="rs-dlg" onInput={edited} onChange={edited}>
        {props.children}
      </div>
    </Dialog>
  )
}

function FolderSelect(props: { label: string; value: string; folders: readonly string[]; onChange: (v: string) => void }) {
  return (
    <label class="dlg-label">
      <span>{props.label}</span>
      <Select value={props.value} options={props.folders.map((p) => ({ value: p, label: folderLabel(p) }))} onChange={props.onChange} />
    </label>
  )
}

/** 新建订阅: the feed's URL and the folder it goes in. qBittorrent names it after its URL, then after its title. */
export function addFeed(ctx: FeedCtx, folder = targetFolder(ctx)): Promise<boolean> {
  const root = ctx.store.root()
  const folders = root ? folderPaths(root) : ['']
  return openModal<boolean>((done) => {
    const [url, setUrl] = createSignal('')
    const [dest, setDest] = createSignal(folders.includes(folder) ? folder : '')
    const submit = async () => {
      const u = url().trim()
      const path = joinPath(dest(), u)
      await rssApi.addFeed(u, path)
      await ctx.store.load()
      const r = ctx.store.root()
      if (r && findNode(r, path)) ctx.select(path)
    }
    return (
      <FormDialog title={t('rss.new_feed')} okText={t('common.add')} okDisabled={!url().trim()} submit={submit} done={done}>
        <label class="dlg-label">
          <span>{t('rss.feed_url')}</span>
          <TextInput mono value={url()} onInput={setUrl} placeholder="https://" inputmode="url" autocomplete="off" spellcheck={false} />
        </label>
        <Show when={folders.length > 1}>
          <FolderSelect label={t('rss.folder')} value={dest()} folders={folders} onChange={setDest} />
        </Show>
      </FormDialog>
    )
  })
}

/** 新建文件夹: its name and the folder it goes in. */
export function addFolder(ctx: FeedCtx, parent = targetFolder(ctx)): Promise<boolean> {
  const root = ctx.store.root()
  const folders = root ? folderPaths(root) : ['']
  return openModal<boolean>((done) => {
    const [name, setName] = createSignal('')
    const [dest, setDest] = createSignal(folders.includes(parent) ? parent : '')
    const problem = () => nameProblem(ctx, name(), dest())
    const submit = async () => {
      const path = joinPath(dest(), name().trim())
      await rssApi.addFolder(path)
      await ctx.store.load()
    }
    return (
      <FormDialog
        title={t('rss.new_folder')}
        okText={t('common.add')}
        okDisabled={!name().trim() || !!problem()}
        problem={name().trim() ? problem() : null}
        submit={submit}
        done={done}
      >
        <label class="dlg-label">
          <span>{t('rss.folder_name')}</span>
          <TextInput value={name()} onInput={setName} autocomplete="off" aria-invalid={name().trim() && problem() ? 'true' : undefined} />
        </label>
        <Show when={folders.length > 1}>
          <FolderSelect label={t('rss.folder_parent')} value={dest()} folders={folders} onChange={setDest} />
        </Show>
      </FormDialog>
    )
  })
}

/** Why `name` cannot be an item in `folder` (empty, a backslash, taken), or null. `self` is the item being renamed. */
function nameProblem(ctx: FeedCtx, name: string, folder: string, self?: string): string | null {
  const v = name.trim()
  if (!v) return t('rss.name_empty')
  if (!validName(v)) return t('rss.name_backslash')
  const path = joinPath(folder, v)
  const root = ctx.store.root()
  if (path !== self && root && findNode(root, path)) return t('rss.name_taken')
  return null
}

// ---- Item actions ----

export async function refreshItem(ctx: FeedCtx, path: string): Promise<void> {
  const paths = path === UNREAD ? topLevel(ctx.store.root()) : [path]
  try {
    await Promise.all(paths.map((p) => rssApi.refreshItem(p)))
  } catch (e) {
    reportError(e)
  }
  await ctx.store.load()
}

export const refreshAll = (ctx: FeedCtx): Promise<void> => refreshItem(ctx, UNREAD)

/** 全部标为已读: a feed, every feed of a folder, or (未读) every feed. Shown at once; the server catches up. */
export async function markAllRead(ctx: FeedCtx, path: string): Promise<void> {
  const paths = path === UNREAD ? topLevel(ctx.store.root()) : [path]
  for (const p of paths) ctx.store.markReadLocal(p)
  try {
    await Promise.all(paths.map((p) => rssApi.markAsRead(p)))
  } catch (e) {
    reportError(e)
  }
  await ctx.store.load()
}

export async function deleteItem(ctx: FeedCtx, path: string): Promise<void> {
  const n = node(ctx, path)
  if (!n) return
  const ok = await confirmDialog({
    title: n.kind === 'folder' ? t('rss.delete_folder_title') : t('rss.delete_feed_title'),
    message:
      n.kind === 'feed'
        ? t('rss.delete_feed_msg', { name: n.name })
        : n.feeds > 0
          ? t('rss.delete_folder_msg', { name: n.name, n: n.feeds })
          : t('rss.delete_empty_folder_msg', { name: n.name }),
    okText: t('common.delete'),
    danger: true,
  })
  if (!ok) return
  try {
    await rssApi.removeItem(path)
    const sel = ctx.selected()
    if (sel === path || sel.startsWith(path + SEP)) ctx.select(parentPath(path) || UNREAD)
  } catch (e) {
    reportError(e)
  }
  await ctx.store.load()
}

/** Renames or moves an item, then shows the new tree. A refusal is thrown: the dialog that asked shows it. */
async function move(ctx: FeedCtx, from: string, to: string): Promise<void> {
  if (from === to) return
  await rssApi.moveItem(from, to)
  ctx.moved(from, to)
  await ctx.store.load()
}

export async function renameItem(ctx: FeedCtx, path: string): Promise<void> {
  const n = node(ctx, path)
  if (!n) return
  const parent = parentPath(path)
  await promptDialog({
    title: n.kind === 'folder' ? t('rss.rename_folder') : t('rss.rename_feed'),
    label: t('common.new_name'),
    initial: n.name,
    validate: (v) => nameProblem(ctx, v, parent, path),
    submit: (v) => move(ctx, path, joinPath(parent, v.trim())),
  })
}

export function moveItemTo(ctx: FeedCtx, path: string): Promise<boolean> {
  const root = ctx.store.root()
  const n = node(ctx, path)
  if (!root || !n) return Promise.resolve(false)
  const targets = moveTargets(root, path)
  const from = parentPath(path)
  return openModal<boolean>((done) => {
    const [dest, setDest] = createSignal(from)
    const problem = () => (dest() === from ? null : nameProblem(ctx, n.name, dest()))
    return (
      <FormDialog
        title={t('rss.move_title', { name: n.name })}
        okText={t('rss.move_ok')}
        okDisabled={dest() === from || !!problem()}
        problem={problem()}
        submit={() => move(ctx, path, joinPath(dest(), n.name))}
        done={done}
      >
        <FolderSelect label={t('rss.move_to')} value={dest()} folders={targets} onChange={setDest} />
      </FormDialog>
    )
  })
}

export async function editFeedUrl(ctx: FeedCtx, path: string): Promise<void> {
  const n = node(ctx, path)
  if (!n || n.kind !== 'feed') return
  await promptDialog({
    title: t('rss.edit_url'),
    label: t('rss.feed_url'),
    initial: n.url,
    validate: (v) => (v.trim() ? null : t('rss.url_empty')),
    submit: async (v) => {
      const url = v.trim()
      if (url === n.url) return
      await rssApi.setFeedURL(path, url)
      await ctx.store.load()
    },
  })
}

async function copy(text: string): Promise<void> {
  if (await copyText(text)) toast.success(t('common.copied'))
  else toast.error(t('common.copy_failed'))
}

/** The menu of a tree node (right click, ⋯, the toolbar's 更多). */
export function itemMenu(ctx: FeedCtx, path: string): MenuItem[] {
  const all = path === UNREAD
  const n = node(ctx, path)
  if (!all && !n) return []
  const unread = all ? (ctx.store.root()?.unread ?? 0) : n!.unread
  const items: MenuItem[] = [
    { id: 'refresh', label: all ? t('rss.refresh_all') : t('common.refresh'), icon: 'refresh', onSelect: () => void refreshItem(ctx, path) },
    { id: 'read', label: t('rss.mark_read'), icon: 'check', disabled: unread === 0, onSelect: () => void markAllRead(ctx, path) },
  ]
  if (all || !n) return items
  if (n.kind === 'folder') {
    items.push(
      { separator: true },
      { id: 'new-feed', label: t('rss.new_feed_here'), icon: 'rss', onSelect: () => void addFeed(ctx, n.path) },
      { id: 'new-folder', label: t('rss.new_folder_here'), icon: 'folder', onSelect: () => void addFolder(ctx, n.path) },
    )
  }
  items.push(
    { separator: true },
    { id: 'rename', label: t('common.rename') + '…', icon: 'edit', shortcut: 'F2', onSelect: () => void renameItem(ctx, path) },
    { id: 'move', label: t('rss.move') + '…', icon: 'move', onSelect: () => void moveItemTo(ctx, path) },
  )
  if (n.kind === 'feed') {
    if (canEditUrl()) items.push({ id: 'url', label: t('rss.edit_url') + '…', icon: 'link', onSelect: () => void editFeedUrl(ctx, path) })
    items.push({ id: 'copy-url', label: t('rss.copy_feed_url'), icon: 'copy', onSelect: () => void copy(n.url) })
  }
  items.push(
    { separator: true },
    { id: 'delete', label: t('common.delete') + '…', icon: 'delete', danger: true, shortcut: 'Del', onSelect: () => void deleteItem(ctx, path) },
  )
  return items
}

// ---- Articles ----

export const downloadArticle = (url: string): void => void openAddDialog({ urls: url })

export function openLink(url: string): void {
  window.open(url, '_blank', 'noopener,noreferrer')
}

/** The menu of an article: download it, open or copy its links, mark it read. */
export function articleMenu(row: ArticleRow, markRead: (row: ArticleRow) => void): MenuItem[] {
  const dl = downloadUrl(row.article)
  const link = pageUrl(row.article)
  const items: MenuItem[] = [
    { id: 'download', label: t('rss.download'), icon: 'download', shortcut: 'Enter', disabled: !dl, onSelect: () => dl && downloadArticle(dl) },
    { id: 'open', label: t('rss.open_link'), icon: 'external', disabled: !link, onSelect: () => link && openLink(link) },
    { separator: true },
    { id: 'copy-dl', label: t('rss.copy_download_url'), icon: 'magnet', disabled: !dl, onSelect: () => dl && void copy(dl) },
    { id: 'copy-link', label: t('rss.copy_link'), icon: 'copy', disabled: !link, onSelect: () => link && void copy(link) },
  ]
  if (!row.article.isRead) {
    items.push({ separator: true }, { id: 'read', label: t('rss.mark_article_read'), icon: 'check', onSelect: () => markRead(row) })
  }
  return items
}
