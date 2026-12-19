import { createMemo, For, Show } from 'solid-js'
import { t } from '~/i18n'
import { Button } from '~/ui/Button'
import { Spinner } from '~/ui/Feedback'
import { Icon, SvgIcon } from '~/ui/Icon'
import type { LoadStatus } from './feedsStore'
import { FOLDER_SVG, UNREAD_SVG } from './icons'
import { findNode, parentPath, UNREAD, type FolderNode, type TreeNode } from './model'

export interface FeedTreeProps {
  root: FolderNode | null
  status: LoadStatus
  error: string
  /** The selected node: an item path or UNREAD. */
  selected: string
  collapsed: readonly string[]
  onToggle: (path: string, open: boolean) => void
  /** `how`: 'key' when the arrow keys moved there (a phone stays on the tree then). */
  onSelect: (path: string, how: 'click' | 'key') => void
  /** Right click, the ⋯ button, or the menu key (`at`: open there, keyboard-style). */
  onMenu: (e: MouseEvent | KeyboardEvent, path: string, at?: { x: number; y: number }) => void
  onDelete: (path: string) => void
  onRename: (path: string) => void
  onRetry: () => void
}

/** A row's spoken name: its name, then how many are unread and whether it failed (the count is drawn, not read). */
function spoken(name: string, unread: number, failed: boolean): string {
  const parts = [name]
  if (unread > 0) parts.push(t('rss.unread_count', { n: unread }))
  if (failed) parts.push(t('rss.feed_error'))
  return parts.join(t('rss.list_sep'))
}

/**
 * The feed tree in the side panel (openlist-web's folder tree): "未读" on top, then folders and feeds with unread
 * counts, refreshing and failed marks. Keys follow the WAI-ARIA tree: ↑/↓/Home/End move (and select), → opens or goes
 * in, ← closes or goes to the parent, Enter/Space select, Delete / F2 / the menu key act on the item.
 */
export function FeedTree(props: FeedTreeProps) {
  const isOpen = (path: string) => !props.collapsed.includes(path)
  /** The one Tab stop: the selected node when it has a row on screen, else "未读". */
  const stop = createMemo(() => {
    const s = props.selected
    if (s === UNREAD || !props.root || !findNode(props.root, s)) return UNREAD
    for (let p = parentPath(s); p; p = parentPath(p)) if (!isOpen(p)) return UNREAD
    return s
  })

  const onKeyDown = (e: KeyboardEvent & { currentTarget: HTMLElement }) => {
    const el = (e.target as HTMLElement).closest<HTMLElement>('[role=treeitem]')
    if (!el || e.altKey || e.ctrlKey || e.metaKey) return
    const all = [...e.currentTarget.querySelectorAll<HTMLElement>('[role=treeitem]')]
    const i = all.indexOf(el)
    const path = el.dataset.path!
    const level = (n: HTMLElement | undefined) => Number(n?.getAttribute('aria-level') ?? 0)
    const expanded = el.getAttribute('aria-expanded')
    let to: HTMLElement | undefined
    if (e.key === 'F10' && e.shiftKey) {
      const r = el.getBoundingClientRect()
      props.onMenu(e, path, { x: r.left + 24, y: r.bottom })
      e.preventDefault()
      return
    }
    if (e.shiftKey) return
    switch (e.key) {
      case 'ArrowDown': to = all[i + 1]; break
      case 'ArrowUp': to = all[i - 1]; break
      case 'Home': to = all[0]; break
      case 'End': to = all[all.length - 1]; break
      case 'ArrowRight':
        if (expanded === 'false') props.onToggle(path, true)
        else if (expanded === 'true' && level(all[i + 1]) > level(el)) to = all[i + 1]
        break
      case 'ArrowLeft':
        if (expanded === 'true') props.onToggle(path, false)
        else to = all.slice(0, i).reverse().find((n) => level(n) < level(el))
        break
      case 'Enter':
      case ' ':
        props.onSelect(path, 'click')
        break
      case 'Delete':
        if (path !== UNREAD) props.onDelete(path)
        break
      case 'F2':
        if (path !== UNREAD) props.onRename(path)
        break
      case 'ContextMenu': {
        const r = el.getBoundingClientRect()
        props.onMenu(e, path, { x: r.left + 24, y: r.bottom })
        break
      }
      default:
        return
    }
    e.preventDefault()
    if (to) {
      to.focus()
      props.onSelect(to.dataset.path!, 'key')
    }
  }

  const menuButton = (path: string) => (
    <button
      type="button"
      class="rs-more"
      tabindex="-1"
      aria-label={t('rss.item_menu')}
      title={t('rss.item_menu')}
      onClick={(e) => {
        e.stopPropagation()
        props.onMenu(e, path)
      }}
    >
      <Icon name="more" size={14} />
    </button>
  )

  const Node = (p: { node: TreeNode; depth: number; pos: number; size: number }) => {
    const folder = () => (p.node.kind === 'folder' ? p.node : null)
    const feed = () => (p.node.kind === 'feed' ? p.node : null)
    const hasKids = () => (folder()?.children.length ?? 0) > 0
    const open = () => isOpen(p.node.path)
    // A collapsed folder shows what is happening inside it.
    const busy = () => feed()?.loading || (!!folder() && !open() && folder()!.loading > 0)
    const failed = () => feed()?.error || (!!folder() && !open() && folder()!.errors > 0)
    const tip = () => {
      const f = feed()
      if (!f) return p.node.name
      const lines = [f.title && f.title !== f.name ? f.title : '', f.url, f.error ? t('rss.feed_error') : '']
      return [f.name, ...lines].filter(Boolean).join('\n')
    }
    return (
      <>
        <div
          class="ti rs-ti"
          classList={{ on: props.selected === p.node.path, 'rs-bad': !!failed() }}
          style={{ 'padding-left': `${8 + p.depth * 14}px` }}
          role="treeitem"
          data-path={p.node.path}
          tabindex={stop() === p.node.path ? 0 : -1}
          aria-level={p.depth + 1}
          aria-setsize={p.size}
          aria-posinset={p.pos}
          aria-selected={props.selected === p.node.path}
          aria-expanded={folder() && hasKids() ? open() : undefined}
          aria-busy={busy() ? 'true' : undefined}
          aria-label={spoken(p.node.name, p.node.unread, !!feed()?.error)}
          title={tip()}
          onClick={() => props.onSelect(p.node.path, 'click')}
          onContextMenu={(e) => {
            e.preventDefault()
            props.onMenu(e, p.node.path)
          }}
        >
          <span
            class="ar"
            onClick={(e) => {
              if (!hasKids()) return
              e.stopPropagation()
              props.onToggle(p.node.path, !open())
            }}
          >
            <Show when={hasKids()}>
              <Icon name={open() ? 'chevron-down' : 'chevron-right'} size={12} />
            </Show>
          </span>
          <span class="rs-ico" classList={{ 'rs-fold': !!folder(), 'rs-feed': !!feed() }}>
            <Show
              when={feed() && (busy() || failed())}
              fallback={<Show when={folder()} fallback={<Icon name="rss" size={16} />}><SvgIcon svg={FOLDER_SVG} /></Show>}
            >
              <Show when={busy()} fallback={<Icon name="warning" size={16} />}>
                <span class="spinner rs-spin" aria-hidden="true" />
              </Show>
            </Show>
          </span>
          <span class="tn">{p.node.name}</span>
          <Show when={folder() && (busy() || failed())}>
            <span class="rs-mark" aria-hidden="true">
              <Show when={busy()} fallback={<Icon name="warning" size={12} />}>
                <span class="spinner rs-spin" />
              </Show>
            </span>
          </Show>
          <Show when={p.node.unread > 0}>
            <span class="rs-n" aria-hidden="true">
              {p.node.unread}
            </span>
          </Show>
          {menuButton(p.node.path)}
        </div>
        <Show when={folder() && open()}>
          <For each={folder()!.children}>
            {(c, i) => <Node node={c} depth={p.depth + 1} pos={i() + 1} size={folder()!.children.length} />}
          </For>
        </Show>
      </>
    )
  }

  return (
    <div class="rs-tree">
      <div role="tree" aria-label={t('rss.feeds')} onKeyDown={onKeyDown}>
        <div
          class="ti rs-ti rs-ti-unread"
          classList={{ on: props.selected === UNREAD }}
          role="treeitem"
          data-path={UNREAD}
          tabindex={stop() === UNREAD ? 0 : -1}
          aria-level={1}
          aria-selected={props.selected === UNREAD}
          aria-label={spoken(t('rss.unread'), props.root?.unread ?? 0, false)}
          onClick={() => props.onSelect(UNREAD, 'click')}
          onContextMenu={(e) => {
            e.preventDefault()
            props.onMenu(e, UNREAD)
          }}
        >
          <span class="ar" />
          <span class="rs-ico rs-unread-ico">
            <SvgIcon svg={UNREAD_SVG} />
          </span>
          <span class="tn">{t('rss.unread')}</span>
          <Show when={(props.root?.unread ?? 0) > 0}>
            <span class="rs-n" aria-hidden="true">
              {props.root!.unread}
            </span>
          </Show>
          {menuButton(UNREAD)}
        </div>
        <Show when={props.root}>
          {(root) => (
            <For each={root().children}>
              {(n, i) => <Node node={n} depth={0} pos={i() + 1} size={root().children.length} />}
            </For>
          )}
        </Show>
      </div>
      <Show when={props.root?.children.length === 0}>
        <div class="rs-tree-note">{t('rss.no_feeds')}</div>
      </Show>
      <Show when={!props.root && props.status === 'loading'}>
        <div class="rs-tree-note">
          <Spinner />
        </div>
      </Show>
      <Show when={!props.root && props.status === 'error'}>
        <div class="rs-tree-note rs-tree-fail" role="alert">
          <span>{props.error || t('rss.load_failed')}</span>
          <Button onClick={() => props.onRetry()}>{t('common.retry')}</Button>
        </div>
      </Show>
    </div>
  )
}
