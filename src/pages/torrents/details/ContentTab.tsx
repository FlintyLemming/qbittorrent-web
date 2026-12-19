import { createComputed, createEffect, createMemo, createSignal, on, Show } from 'solid-js'
import { createStore, reconcile } from 'solid-js/store'
import * as api from '~/api'
import type { FilePriority, TorrentFile } from '~/api/types'
import { t } from '~/i18n'
import { reportError } from '~/lib/errors'
import { formatPercent, formatSize } from '~/lib/format'
import { sync, syncNow } from '~/state/sync'
import { narrow } from '~/state/viewport'
import { Button, IconButton } from '~/ui/Button'
import type { Column } from '~/ui/DataTable'
import { promptDialog } from '~/ui/Dialog'
import { ProgressBar, Spinner } from '~/ui/Feedback'
import { Icon } from '~/ui/Icon'
import { openMenuFrom, type MenuItem } from '~/ui/Menu'
import { SearchBox } from '~/ui/SearchBox'
import { CheckBox, Ctl, GlyphButton, PRIORITIES, prioLabel, PrioritySelect } from './controls'
import {
  allDirs,
  buildTree,
  checkChange,
  defaultExpanded,
  filesUnder,
  nameProblem,
  remapPaths,
  renamedPath,
  sharedPriority,
  visibleRows,
  type FileNode,
} from './filetree'
import { tableLayout } from './layout'
import { createPolled } from './poller'
import type { TabProps } from './slot'
import { createTableSel, sameList } from './tablesel'
import { TableView } from './TableView'
import { pollable } from './util'

/** The open folders of the torrent last shown, so switching tabs and back keeps them. */
let lastOpen: { hash: string; open: Set<string> } | null = null

/** 内容: the torrent's files as a folder tree, with download check boxes, priorities, renaming and a name filter. */
export function ContentTab(props: TabProps) {
  const torrent = () => sync.torrents[props.hash]
  const polled = createPolled<TorrentFile[]>({
    hash: () => props.hash,
    cache: 'files',
    allowed: pollable(() => props.hash),
    load: (hash, signal) => api.torrents.files(hash, signal),
  })
  const tree = createMemo(() => buildTree(polled.data() ?? []))
  const [nodes, setNodes] = createStore<Record<string, FileNode>>({})
  // Before the rows render, so a new row never shows a blank node first.
  createComputed(() => setNodes(reconcile(tree().nodes)))

  // Open folders: kept across polls; the top level opens on first sight of a torrent.
  const [open, setOpenRaw] = createSignal<Set<string> | null>(lastOpen?.hash === props.hash ? lastOpen.open : null)
  const setOpen = (next: Set<string>) => {
    lastOpen = { hash: props.hash, open: next }
    setOpenRaw(next)
  }
  const [filter, setFilter] = createSignal('')
  createEffect(
    on(
      () => props.hash,
      (hash) => {
        setOpenRaw(lastOpen?.hash === hash ? lastOpen.open : null)
        setFilter('')
      },
      { defer: true },
    ),
  )
  createEffect(() => {
    if (open() === null && polled.data()?.length) setOpen(defaultExpanded(tree()))
  })
  const filtering = () => filter().trim() !== ''
  const isOpen = (path: string) => filtering() || !!open()?.has(path)
  const toggleOpen = (path: string, to?: boolean) => {
    if (filtering() || !nodes[path]?.dir) return
    const next = new Set(open() ?? [])
    if (to ?? !next.has(path)) next.add(path)
    else next.delete(path)
    setOpen(next)
  }

  const layout = tableLayout('files', (col) => col !== 'name')
  const order = createMemo(() => visibleRows(tree(), { expanded: open() ?? new Set(), filter: filter(), sort: layout.sort() }), [], {
    equals: sameList,
  })
  const ts = createTableSel(order)
  /** What a rename applies to: the one selected row, else the keyboard cursor's. */
  const single = createMemo(() => {
    const k = ts.keys()
    return k.length === 1 ? k[0]! : k.length === 0 ? ts.cursor() : null
  })

  const noMetadata = () => {
    const tor = torrent()
    if (tor?.has_metadata === false) return true
    return !polled.data()?.length && (tor?.state === 'metaDL' || tor?.state === 'forcedMetaDL')
  }

  // ---- Changes ----

  const apply = async (hash: string, ids: number[], priority: FilePriority) => {
    if (!ids.length) return
    try {
      await api.torrents.setFilePriority(hash, ids, priority)
      await polled.refresh()
      void syncNow()
    } catch (e) {
      reportError(e)
    }
  }
  const setPriority = (paths: readonly string[], priority: FilePriority) => apply(props.hash, filesUnder(tree(), paths), priority)
  const toggleCheck = (path: string) => {
    const { ids, priority } = checkChange(tree(), path)
    return apply(props.hash, ids, priority)
  }

  const rename = () => {
    const path = single()
    const n = path === null ? undefined : tree().nodes[path]
    if (!path || !n) return
    const hash = props.hash
    const parent = path.includes('/') ? path.slice(0, path.lastIndexOf('/')) : null
    const siblings = new Set((parent === null ? tree().top : (tree().nodes[parent]?.children ?? [])).map((p) => tree().nodes[p]?.name))
    // The request runs inside the dialog: a refusal (a name the server will not take) stays there with its reason.
    void promptDialog({
      title: n.dir ? t('details.fl.rename_folder') : t('details.fl.rename_file'),
      label: t('common.new_name'),
      initial: n.name,
      selectBase: !n.dir,
      okText: t('common.rename'),
      validate: (text) => {
        const problem = nameProblem(text)
        if (problem) return t(problem)
        const name = text.trim()
        return name !== n.name && siblings.has(name) ? t('details.fl.name_taken') : null
      },
      submit: async (text) => {
        const name = text.trim()
        if (name === n.name) return
        const to = renamedPath(path, name)
        if (n.dir) await api.torrents.renameFolder(hash, path, to)
        else await api.torrents.renameFile(hash, path, to)
        if (props.hash === hash) {
          if (n.dir && open()) setOpen(remapPaths(open()!, path, to))
          ts.dispatch({ t: 'click', name: to })
        }
        await polled.refresh()
        void syncNow()
      },
    })
  }

  const expandAll = () => setOpen(new Set(allDirs(tree())))
  const collapseAll = () => setOpen(new Set())

  const prioItems = (paths: readonly string[]): MenuItem[] => {
    const cur = sharedPriority(tree(), paths)
    return PRIORITIES.map((p) => ({
      id: `prio-${p}`,
      label: prioLabel(p),
      radio: true,
      checked: cur === p,
      disabled: !paths.length,
      onSelect: () => void setPriority(paths, p),
    }))
  }
  const menuItems = (): MenuItem[] => [
    ...prioItems(ts.keys()),
    { separator: true },
    { id: 'rename', label: t('details.fl.rename'), icon: 'edit', shortcut: 'F2', disabled: ts.keys().length !== 1, onSelect: rename },
    { separator: true },
    { id: 'expand', label: t('details.fl.expand_all'), disabled: filtering(), onSelect: expandAll },
    { id: 'collapse', label: t('details.fl.collapse_all'), disabled: filtering(), onSelect: collapseAll },
  ]

  props.slot.use(
    <>
      <SearchBox value={filter()} onInput={setFilter} placeholder={t('details.fl.filter')} class="td-filter" />
      <Button
        caret
        aria-haspopup="menu"
        aria-label={t('details.fl.set_prio')}
        disabled={!ts.keys().length}
        title={t('details.fl.set_prio')}
        onClick={(e) => openMenuFrom(e, prioItems(ts.keys()))}
      >
        {t('details.fl.priority_short')}
      </Button>
      <IconButton icon="edit" label={t('details.fl.rename')} disabled={single() === null} onClick={rename} />
      <GlyphButton glyph="expandAll" label={t('details.fl.expand_all')} disabled={filtering()} onClick={expandAll} />
      <GlyphButton glyph="collapseAll" label={t('details.fl.collapse_all')} disabled={filtering()} onClick={collapseAll} />
    </>,
  )

  // ---- Cells: each reads its node from the store, so a poll changes only the figures that moved ----

  function Name(p: { path: string; meta?: boolean }) {
    const n = () => nodes[p.path]
    return (
      <div class="td-tree" style={{ '--td-depth': String(n()?.depth ?? 0) }}>
        <Show when={n()?.dir} fallback={<span class="td-ar" aria-hidden="true" />}>
          <Ctl>
            <button
              type="button"
              class="td-ar"
              classList={{ open: isOpen(p.path) }}
              tabindex="-1"
              aria-label={isOpen(p.path) ? t('details.fl.collapse') : t('details.fl.expand')}
              aria-expanded={isOpen(p.path)}
              onClick={() => toggleOpen(p.path)}
            >
              <Icon name="chevron-right" size={12} />
            </button>
          </Ctl>
        </Show>
        <Ctl>
          <CheckBox
            checked={n()?.wanted === 'all'}
            indeterminate={n()?.wanted === 'some'}
            label={t('details.fl.download', { name: n()?.name ?? '' })}
            onChange={() => void toggleCheck(p.path)}
          />
        </Ctl>
        <span class="td-ficon" classList={{ dir: !!n()?.dir }}>
          <Icon name={n()?.dir ? 'folder' : 'file'} size={16} />
        </span>
        <Show
          when={p.meta}
          fallback={
            <span class="td-fname" classList={{ skip: n()?.wanted === 'none' }}>
              {n()?.name}
            </span>
          }
        >
          <div class="td-two">
            <div class="td-l1 td-fname" classList={{ skip: n()?.wanted === 'none' }}>
              {n()?.name}
            </div>
            <div class="td-l2">
              <span>{formatSize(n()?.size ?? 0)}</span>
              <span>{formatPercent(n()?.progress ?? 0)}</span>
            </div>
          </div>
        </Show>
      </div>
    )
  }

  const progress = (k: string) => (
    <div class="td-pg">
      <ProgressBar value={(nodes[k]?.progress ?? 0) * 100} tone={(nodes[k]?.progress ?? 0) >= 1 ? 'green' : 'blue'} />
      <span>{formatPercent(nodes[k]?.progress ?? 0)}</span>
    </div>
  )
  const priority = (k: string) => (
    <Ctl>
      <PrioritySelect
        value={nodes[k]?.priority ?? 1}
        label={t('details.fl.prio_of', { name: nodes[k]?.name ?? '' })}
        onChange={(p) => void setPriority([k], p)}
      />
    </Ctl>
  )

  const wide = (): Column<string>[] => [
    { id: 'name', label: t('details.fl.name'), width: 280, grow: true, sortable: true, render: (k) => <Name path={k} />, cellTitle: (k) => k },
    { id: 'size', label: t('details.fl.size'), width: 88, align: 'right', muted: true, sortable: true, render: (k) => formatSize(nodes[k]?.size ?? 0) },
    { id: 'progress', label: t('details.fl.progress'), width: 140, sortable: true, render: progress },
    { id: 'priority', label: t('details.fl.priority'), width: 112, sortable: true, class: 'td-pcell', render: priority },
    { id: 'remaining', label: t('details.fl.remaining'), width: 88, align: 'right', muted: true, sortable: true, render: (k) => formatSize(nodes[k]?.remaining ?? 0) },
    {
      id: 'availability',
      label: t('details.fl.availability'),
      width: 80,
      align: 'right',
      muted: true,
      sortable: true,
      render: (k) => {
        const a = nodes[k]?.availability ?? -1
        return a < 0 ? '—' : formatPercent(Math.min(1, a))
      },
    },
  ]
  // A phone: the name over its size and progress, and the priority beside it.
  const stacked = (): Column<string>[] => [
    { id: 'name', label: t('details.fl.name'), width: 160, grow: true, sortable: true, render: (k) => <Name path={k} meta /> },
    { id: 'priority', label: t('details.fl.priority_short'), width: 96, sortable: true, class: 'td-pcell', render: priority },
  ]
  const columns = createMemo(() => (narrow() ? stacked() : wide()))

  const onKeyDown = (e: KeyboardEvent): boolean => {
    if (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return false
    const cur = ts.cursor()
    const n = cur === null ? undefined : nodes[cur]
    if (e.key === 'F2') rename()
    else if (!n || cur === null) return false
    else if (e.key === 'ArrowRight' && n.dir && !isOpen(cur)) toggleOpen(cur, true)
    else if (e.key === 'ArrowLeft' && n.dir && isOpen(cur) && !filtering()) toggleOpen(cur, false)
    else if (e.key === 'ArrowLeft' && cur.includes('/')) {
      const parent = cur.slice(0, cur.lastIndexOf('/'))
      ts.dispatch({ t: 'click', name: parent })
      ts.reveal(parent)
    } else if (e.key === 'Enter' && n.dir) toggleOpen(cur)
    else return false
    e.preventDefault()
    return true
  }

  // Built once per state: the table tests it before showing it, which would build it twice.
  const empty = createMemo(() => (polled.loading() ? <Spinner /> : filtering() ? t('details.fl.no_match') : t('details.fl.empty')))

  return (
    <Show
      when={!noMetadata()}
      fallback={
        <div class="empty td-empty" role="status">
          <Spinner delay={0} />
          <div class="empty-title">{t('details.fl.metadata')}</div>
          <div class="empty-hint">{t('details.fl.metadata_hint')}</div>
        </div>
      }
    >
      <TableView
        label={t('details.fl.label')}
        class="td-files"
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
        menuLabel={t('details.tab.content')}
        onKeyDown={onKeyDown}
        onActivate={(k) => toggleOpen(k)}
        dim={(k) => nodes[k]?.wanted === 'none'}
      />
    </Show>
  )
}
