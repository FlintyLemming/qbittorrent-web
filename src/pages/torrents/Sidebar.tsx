import { createMemo, For, Show, type JSX } from 'solid-js'
import { t, type DictKey } from '~/i18n'
import { STATUS_FILTERS, type StatusFilter } from '~/lib/torrent'
import { Icon, type IconName } from '~/ui/Icon'
import { TRACKER_STATUSES, type CategoryRow, type Filters, type SideCounts, type TrackerStatus } from './filters'
import type { SideEntry } from './sideMenu'

const STATUS_ICONS: Record<StatusFilter, IconName> = {
  all: 'list',
  downloading: 'down',
  seeding: 'up',
  completed: 'check-circle',
  running: 'play',
  stopped: 'pause',
  active: 'gauge',
  inactive: 'power',
  stalled: 'clock',
  stalled_uploading: 'up',
  stalled_downloading: 'down',
  checking: 'refresh',
  moving: 'move',
  errored: 'warning',
}

type EntryTone = 'danger' | 'warn'

/** The tracker trouble entries: the official WebUI's red error marks and amber warning mark (tinted while any count). */
const TRACKER_STATUS_VIEW: Record<TrackerStatus, { icon: IconName; label: DictKey; hint: DictKey; tone: EntryTone }> = {
  '#error': { icon: 'x-circle', label: 'torrents.tracker_error', hint: 'torrents.tracker_error_hint', tone: 'danger' },
  '#other': { icon: 'plug', label: 'torrents.tracker_other_error', hint: 'torrents.tracker_other_error_hint', tone: 'danger' },
  '#warning': { icon: 'warning', label: 'torrents.tracker_warning', hint: 'torrents.tracker_warning_hint', tone: 'warn' },
}

export type SectionId = 'status' | 'categories' | 'tags' | 'trackers'

export interface SidebarProps {
  counts: SideCounts
  filters: Filters
  categories: CategoryRow[]
  tags: string[]
  trackers: string[]
  /** The server flags tracker trouble (Web API 2.11.7+): list 跟踪器错误 / 其他错误 / 警告 after 无跟踪器. */
  trackerStatuses: boolean
  /** Folded sections and category parents ('cat:<name>'). */
  folded: readonly string[]
  onToggleFold: (id: string) => void
  onFilter: (patch: Partial<Filters>) => void
  /** Opens an entry's menu: at the pointer, under the entry (`at`, from the keyboard) or as a sheet (touch). */
  onMenu: (entry: SideEntry, e: MouseEvent | KeyboardEvent, at?: { x: number; y: number }) => void
}

/**
 * The filter lists (状态 / 分类 / 标签 / 跟踪器): the desktop side panel and, on phones, the drawer's content. Each section
 * folds; ↑ / ↓ move between entries; the menu key or Shift+F10 opens an entry's menu.
 */
export function Sidebar(props: SidebarProps) {
  const isFolded = (id: string) => props.folded.includes(id)
  // With subcategories the list is a tree: every category leaves room for the arrows, so the names line up.
  const tree = createMemo(() => props.categories.some((c) => c.hasChildren))

  // Arrow keys walk the entries and headings, as a tree does.
  const onKeyDown = (e: KeyboardEvent) => {
    if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(e.key)) return
    const root = e.currentTarget as HTMLElement
    const stops = [...root.querySelectorAll<HTMLElement>('.tp-sh, .tp-it > .ti')]
    const i = stops.indexOf(document.activeElement as HTMLElement)
    if (i < 0) return
    e.preventDefault()
    const next = e.key === 'Home' ? 0 : e.key === 'End' ? stops.length - 1 : Math.min(stops.length - 1, Math.max(0, i + (e.key === 'ArrowDown' ? 1 : -1)))
    stops[next]?.focus()
  }

  return (
    <nav class="tp-side-in" aria-label={t('torrents.filters')} onKeyDown={onKeyDown}>
      <Section id="status" title={t('torrents.sec_status')} folded={isFolded('status')} onToggle={props.onToggleFold}>
        <For each={STATUS_FILTERS}>
          {(f) => (
            <Entry
              icon={STATUS_ICONS[f]}
              label={t(`status.${f}` as DictKey)}
              count={props.counts.status[f]}
              on={props.filters.status === f}
              onPick={() => props.onFilter({ status: f })}
              onMenu={(e, at) => props.onMenu({ kind: 'status', value: f, label: t(`status.${f}` as DictKey) }, e, at)}
            />
          )}
        </For>
      </Section>

      <Section id="categories" title={t('torrents.sec_categories')} folded={isFolded('categories')} onToggle={props.onToggleFold}>
        <Entry
          icon="folder"
          label={t('common.all')}
          count={props.counts.total}
          on={props.filters.category === null}
          onPick={() => props.onFilter({ category: null })}
          onMenu={(e, at) => props.onMenu({ kind: 'category', value: null, label: t('common.all') }, e, at)}
          more
        />
        <Entry
          icon="folder"
          label={t('torrents.uncategorized')}
          count={props.counts.uncategorized}
          on={props.filters.category === ''}
          onPick={() => props.onFilter({ category: '' })}
          onMenu={(e, at) => props.onMenu({ kind: 'category', value: '', label: t('torrents.uncategorized') }, e, at)}
          more
        />
        <For each={props.categories}>
          {(c) => (
            <Entry
              icon="folder"
              label={c.label}
              title={c.name}
              depth={c.depth}
              tree={tree()}
              dim={!c.real}
              count={props.counts.categories.get(c.name) ?? 0}
              on={props.filters.category === c.name}
              fold={c.hasChildren ? { open: !isFolded('cat:' + c.name), toggle: () => props.onToggleFold('cat:' + c.name) } : undefined}
              onPick={() => props.onFilter({ category: c.name })}
              onMenu={(e, at) => props.onMenu({ kind: 'category', value: c.name, label: c.name }, e, at)}
              more
            />
          )}
        </For>
      </Section>

      <Section id="tags" title={t('torrents.sec_tags')} folded={isFolded('tags')} onToggle={props.onToggleFold}>
        <Entry
          icon="tag"
          label={t('common.all')}
          count={props.counts.total}
          on={props.filters.tag === null}
          onPick={() => props.onFilter({ tag: null })}
          onMenu={(e, at) => props.onMenu({ kind: 'tag', value: null, label: t('common.all') }, e, at)}
          more
        />
        <Entry
          icon="tag"
          label={t('torrents.untagged')}
          count={props.counts.untagged}
          on={props.filters.tag === ''}
          onPick={() => props.onFilter({ tag: '' })}
          onMenu={(e, at) => props.onMenu({ kind: 'tag', value: '', label: t('torrents.untagged') }, e, at)}
          more
        />
        <For each={props.tags}>
          {(tag) => (
            <Entry
              icon="tag"
              label={tag}
              title={tag}
              count={props.counts.tags.get(tag) ?? 0}
              on={props.filters.tag === tag}
              onPick={() => props.onFilter({ tag })}
              onMenu={(e, at) => props.onMenu({ kind: 'tag', value: tag, label: tag }, e, at)}
              more
            />
          )}
        </For>
      </Section>

      <Section id="trackers" title={t('torrents.sec_trackers')} folded={isFolded('trackers')} onToggle={props.onToggleFold}>
        <Entry
          icon="globe"
          label={t('common.all')}
          count={props.counts.total}
          on={props.filters.tracker === null}
          onPick={() => props.onFilter({ tracker: null })}
          onMenu={(e, at) => props.onMenu({ kind: 'tracker', value: null, label: t('common.all') }, e, at)}
        />
        <Entry
          icon="globe"
          label={t('torrents.trackerless')}
          count={props.counts.trackerless}
          on={props.filters.tracker === ''}
          onPick={() => props.onFilter({ tracker: '' })}
          onMenu={(e, at) => props.onMenu({ kind: 'tracker', value: '', label: t('torrents.trackerless') }, e, at)}
        />
        <Show when={props.trackerStatuses}>
          <For each={TRACKER_STATUSES}>
            {(s) => {
              const view = TRACKER_STATUS_VIEW[s]
              const count = () => props.counts.trackerStatus[s]
              return (
                <Entry
                  icon={view.icon}
                  tone={count() > 0 ? view.tone : undefined}
                  label={t(view.label)}
                  title={t(view.hint)}
                  count={count()}
                  on={props.filters.tracker === s}
                  onPick={() => props.onFilter({ tracker: s })}
                  onMenu={(e, at) => props.onMenu({ kind: 'tracker', value: s, label: t(view.label) }, e, at)}
                />
              )
            }}
          </For>
        </Show>
        <For each={props.trackers}>
          {(host) => (
            <Entry
              icon="server"
              label={host}
              title={host}
              count={props.counts.trackers.get(host) ?? 0}
              on={props.filters.tracker === host}
              onPick={() => props.onFilter({ tracker: host })}
              onMenu={(e, at) => props.onMenu({ kind: 'tracker', value: host, label: host }, e, at)}
            />
          )}
        </For>
      </Section>
    </nav>
  )
}

function Section(props: { id: SectionId; title: string; folded: boolean; onToggle: (id: string) => void; children: JSX.Element }) {
  return (
    <div class="tp-sec">
      <button type="button" class="tp-sh" aria-expanded={!props.folded} onClick={() => props.onToggle(props.id)}>
        <Icon name={props.folded ? 'chevron-right' : 'chevron-down'} size={12} />
        <span>{props.title}</span>
      </button>
      <Show when={!props.folded}>
        <div role="group" aria-label={props.title}>
          {props.children}
        </div>
      </Show>
    </div>
  )
}

function Entry(props: {
  icon: IconName
  /** Tints the icon (not while the entry is picked: it then takes the selection's colour). */
  tone?: EntryTone
  label: string
  count: number
  on: boolean
  title?: string
  depth?: number
  /** One of a category tree's entries (room for the arrow before it). */
  tree?: boolean
  /** A parent kept for its subcategories, no category of its own. */
  dim?: boolean
  fold?: { open: boolean; toggle: () => void }
  /** Touch screens get a ⋯ button for the menu a long press would not reliably open. */
  more?: boolean
  onPick: () => void
  onMenu: (e: MouseEvent | KeyboardEvent, at?: { x: number; y: number }) => void
}) {
  let btn!: HTMLButtonElement
  return (
    <div
      class="tp-it"
      classList={{ 'has-more': !!props.more, 'tp-tree': !!props.tree }}
      style={{ '--d': props.depth ?? 0 }}
      onContextMenu={(e) => props.onMenu(e)}
    >
      <Show when={props.fold}>
        {(f) => (
          <button
            type="button"
            class="tp-fold"
            tabindex="-1"
            aria-label={f().open ? t('torrents.collapse') : t('torrents.expand')}
            aria-expanded={f().open}
            onClick={() => f().toggle()}
          >
            <Icon name={f().open ? 'chevron-down' : 'chevron-right'} size={12} />
          </button>
        )}
      </Show>
      <button
        ref={btn}
        type="button"
        class="ti"
        classList={{ on: props.on, 'tp-virtual': !!props.dim, 'tp-ic-danger': props.tone === 'danger', 'tp-ic-warn': props.tone === 'warn' }}
        aria-pressed={props.on}
        title={props.title}
        onClick={() => props.onPick()}
        onKeyDown={(e) => {
          if (e.key === 'ContextMenu' || (e.key === 'F10' && e.shiftKey)) {
            e.preventDefault()
            const r = btn.getBoundingClientRect()
            props.onMenu(e, { x: r.left, y: r.bottom })
          } else if (props.fold && (e.key === 'ArrowRight' || e.key === 'ArrowLeft')) {
            // → opens a parent, ← folds it, as in a tree.
            if ((e.key === 'ArrowRight') !== props.fold.open) props.fold.toggle()
            e.preventDefault()
          }
        }}
      >
        <Icon name={props.icon} size={14} />
        <span class="tn">{props.label}</span>
        <span class="n">{props.count}</span>
      </button>
      <Show when={props.more}>
        <button
          type="button"
          class="tp-more"
          tabindex="-1"
          aria-label={t('torrents.item_menu', { name: props.label })}
          onClick={(e) => {
            e.stopPropagation()
            props.onMenu(e)
          }}
        >
          <Icon name="more" size={14} />
        </button>
      </Show>
    </div>
  )
}
