import { createMemo, createSignal, createUniqueId, For, onCleanup, Show } from 'solid-js'
import { createStore } from 'solid-js/store'
import { ApiError } from '~/api/http'
import * as torrentsApi from '~/api/torrents'
import { apiAtLeast } from '~/api/version'
import { t } from '~/i18n'
import { formatSize } from '~/lib/format'
import { persisted } from '~/state/persist'
import { loadQbPrefs, qbPrefs } from '~/state/qbprefs'
import { categoryList, sync } from '~/state/sync'
import { Button, IconButton } from '~/ui/Button'
import { createSubmit, Dialog, DialogFoot, openModal } from '~/ui/Dialog'
import { Checkbox, Select, TextInput } from '~/ui/Field'
import { Icon } from '~/ui/Icon'
import { PathInput } from '~/ui/PathInput'
import { TagPicker } from '~/ui/TagPicker'
import {
  addOutcome,
  autoSavePath,
  CONTENT_LAYOUTS,
  defaultForm,
  emptyMemory,
  manualSavePath,
  parseAddResult,
  STOP_CONDITIONS,
  toAddOptions,
  validMemory,
  type AddError,
  type AddForm,
  type AddMemory,
  type AddOutcome,
  type ContentLayout,
  type StopCondition,
} from './addForm'
import { categoryEditDialog } from './CategoryDialogs'
import { extractLinks, linkInfo, splitLinks, type LinkInfo, type LinkKind } from './links'
import { categoryRows } from './names'
import type { ShareError } from './limits'
import { LimitInput, ShareLimitsFields, shareErrorText } from './parts'
import { pushRecentPath, recentPaths } from './recent'
import { isTorrentFile, parseTorrentFile, readFileBytes, type TorrentMeta } from './torrentFile'

const [memory, setMemory] = persisted<AddMemory>('actions.add', emptyMemory(), validMemory)

export { addOutcomeMessage } from './addForm'

export interface AddInput {
  urls?: string
  files?: readonly File[]
}

/** The open dialog's intake: a second drop or paste while it is up adds to it instead of opening another. */
let intake: ((input: AddInput) => void) | null = null

/** Hands links and files to the add dialog if one is open; false when none is. */
export function feedOpenAddDialog(input: AddInput): boolean {
  if (!intake) return false
  intake(input)
  return true
}

/** qBittorrent 5.0's default for `torrent_file_size_limit`; older servers take files of any size. */
const DEFAULT_FILE_LIMIT = 100 * 1024 * 1024

interface FileEntry {
  key: string
  file: File
  meta?: TorrentMeta
  error?: string
  parsing: boolean
}

const LAYOUT_KEYS = {
  Original: 'actions.layout_original',
  Subfolder: 'actions.layout_subfolder',
  NoSubfolder: 'actions.layout_no_subfolder',
} as const satisfies Record<ContentLayout, string>

const STOP_KEYS = {
  None: 'actions.stop_none',
  MetadataReceived: 'actions.stop_metadata',
  FilesChecked: 'actions.stop_checked',
} as const satisfies Record<StopCondition, string>

const KIND_KEYS = {
  magnet: 'actions.kind_magnet',
  http: 'actions.kind_http',
  bc: 'actions.kind_bc',
  hash: 'actions.kind_hash',
  invalid: 'actions.kind_invalid',
} as const satisfies Record<LinkKind, string>

/** The share-limit field an add error names, if it names one. */
const shareError = (e: AddError | null): ShareError | null => (e === 'ratio' || e === 'seed' || e === 'inactive' ? e : null)

function addErrorText(e: AddError): string {
  if (e === 'dl_limit' || e === 'ul_limit') return t('actions.bad_limit')
  if (e === 'nothing') return t('actions.add_nothing')
  return shareErrorText(e)
}

/**
 * The add-torrent dialog: links (magnet, http(s), info-hashes; one per line) and .torrent files (picked or dropped, read
 * here for name, size and file count), with every option of torrents/add. Defaults come from the server's preferences;
 * the category, download order and "more options" are remembered. Resolves to what was added (how many, how many are
 * still being fetched, how many the server refused), or null when cancelled.
 */
export function addTorrentDialog(input: AddInput = {}): Promise<AddOutcome | null> {
  return openModal<AddOutcome | null>((done) => {
    let closed = false
    const close = (outcome: AddOutcome | null) => {
      if (closed) return
      closed = true
      done(outcome)
    }

    const ids = {
      links: createUniqueId(),
      tmm: createUniqueId(),
      save: createUniqueId(),
      dlPath: createUniqueId(),
      category: createUniqueId(),
      tags: createUniqueId(),
      rename: createUniqueId(),
      layout: createUniqueId(),
      stop: createUniqueId(),
      dlLimit: createUniqueId(),
      upLimit: createUniqueId(),
      share: createUniqueId(),
      more: createUniqueId(),
      seedHint: createUniqueId(),
    }

    // ---- What to add ----
    const [text, setText] = createSignal(input.urls ? extractLinks(input.urls).join('\n') || input.urls.trim() : '')
    const [files, setFiles] = createStore<FileEntry[]>([])
    const [dropNote, setDropNote] = createSignal('')
    const [dragging, setDragging] = createSignal(false)
    let dragDepth = 0
    let fileInput!: HTMLInputElement

    const links = createMemo<LinkInfo[]>(() => splitLinks(text()).map(linkInfo))
    const goodLinks = createMemo(() => links().filter((l) => l.kind !== 'invalid'))
    const badLinks = createMemo(() => links().length - goodLinks().length)
    const goodFiles = createMemo(() => files.filter((f) => f.meta && !f.error))
    const parsing = createMemo(() => files.some((f) => f.parsing))
    const count = createMemo(() => goodLinks().length + goodFiles().length)
    const exists = (id: string | undefined) => !!id && !!sync.torrents[id]
    const knownSize = createMemo(() => {
      let size = 0
      let complete = true
      for (const f of goodFiles()) size += f.meta!.size
      for (const l of goodLinks()) {
        if (l.size === undefined) complete = false
        else size += l.size
      }
      return complete ? size : null
    })
    /** The one item's name, for the rename field's placeholder. */
    const singleName = createMemo(() => {
      if (count() !== 1) return ''
      return goodFiles()[0]?.meta?.name ?? goodLinks()[0]?.name ?? ''
    })

    /** The largest .torrent file the server takes (5.0+; set in its preferences, which may still be on their way). */
    const fileLimit = async (): Promise<number> => {
      const v = (await loadQbPrefs().catch(() => qbPrefs()))?.torrent_file_size_limit
      return typeof v === 'number' && v > 0 ? v : DEFAULT_FILE_LIMIT
    }
    const patchFile = (key: string, patch: Partial<FileEntry>) => setFiles((f) => f.key === key, patch)

    const ingest = async (list: readonly File[]) => {
      setError('')
      const torrents = list.filter(isTorrentFile)
      setDropNote(list.length > torrents.length ? t('actions.not_torrent', { n: list.length - torrents.length }) : '')
      for (const file of torrents) {
        const key = `${file.name}\u0000${file.size}\u0000${file.lastModified}`
        if (files.some((f) => f.key === key)) continue
        setFiles(files.length, { key, file, parsing: true })
        const limit = apiAtLeast('2.11.0') ? await fileLimit() : Infinity
        if (file.size > limit) {
          if (!closed) patchFile(key, { parsing: false, error: t('actions.file_too_big', { size: formatSize(limit) }) })
          continue
        }
        try {
          const meta = await parseTorrentFile(await readFileBytes(file))
          if (!closed) patchFile(key, { parsing: false, meta })
        } catch {
          if (!closed) patchFile(key, { parsing: false, error: t('actions.bad_torrent') })
        }
      }
    }
    const removeFile = (key: string) => setFiles((l) => l.filter((f) => f.key !== key))
    const appendLinks = (more: readonly string[]) => {
      if (!more.length) return
      setText((prev) => (prev.trim() ? prev.replace(/\s+$/, '') + '\n' : '') + more.join('\n'))
    }

    // ---- Options ----
    /** API 2.16 (qBittorrent 5.3) names "skip hash check" seed mode. */
    const seedMode = apiAtLeast('2.16.0')
    const touched = new Set<keyof AddForm>()
    const [form, setForm] = createStore<AddForm>(defaultForm(qbPrefs(), memory(), sync.categories))
    const [more, setMore] = createSignal(memory().more)
    /** The option OK found not valid: marked on its field, the message in the footer. */
    const [bad, setBad] = createSignal<AddError | null>(null)
    const update = <K extends keyof AddForm>(key: K, value: AddForm[K]) => {
      touched.add(key)
      setForm({ [key]: value } as Partial<AddForm>)
      setError('')
      setBad(null)
    }
    // Preferences not loaded yet (or stale): the defaults follow them once in, for what has not been changed here.
    void loadQbPrefs()
      .then((p) => {
        if (closed) return
        const d = defaultForm(p, memory(), sync.categories)
        for (const key of Object.keys(d) as (keyof AddForm)[]) if (!touched.has(key)) setForm({ [key]: d[key] } as Partial<AddForm>)
        // The default path follows the category picked here, not the remembered one the defaults were made with.
        if (!touched.has('savePath')) setForm('savePath', manualSavePath(p, sync.categories, form.category))
      })
      .catch(() => {}) // built-in defaults stay

    const setCategory = (name: string) => {
      update('category', name)
      // A manual path nobody typed follows the category, when the server says category paths apply in manual mode.
      if (!touched.has('savePath')) setForm('savePath', manualSavePath(qbPrefs(), sync.categories, name))
    }
    const newCategory = async () => {
      const name = await categoryEditDialog()
      if (name && !closed) setCategory(name)
    }
    const shownSavePath = () => (form.autoTMM ? autoSavePath(qbPrefs(), sync.categories, form.category) : form.savePath)
    const pathSuggestions = createMemo(() => {
      const base = typeof qbPrefs()?.save_path === 'string' ? (qbPrefs()!.save_path as string) : ''
      return [...new Set([base, ...recentPaths()].filter(Boolean))]
    })
    const categoryOptions = createMemo(() => [
      { value: '', label: t('actions.no_category') },
      // Full names ("Linux/Ubuntu"), as qBittorrent's own list: a closed select shows only the label, and a leaf name
      // alone ("Ubuntu") would not say which parent it is under. Sorted by name, a subcategory follows its parent.
      ...categoryRows(categoryList(), false).map((r) => ({ value: r.name, label: r.name })),
      // A category chosen here but not (yet) in the live list stays selectable.
      ...(form.category && !sync.categories[form.category] ? [{ value: form.category, label: form.category }] : []),
    ])

    // ---- Submit ----
    let outcome: AddOutcome | null = null
    const { busy, error, setError, submit } = createSubmit(
      async () => {
        if (parsing()) return false
        const built = toAddOptions(form, { urls: goodLinks().map((l) => l.line), files: goodFiles().map((f) => f.file) })
        if ('error' in built) {
          setError(addErrorText(built.error))
          setBad(built.error)
          // A limit that is not valid is under "More options": show it.
          if (built.error !== 'nothing') setMore(true)
          return false
        }
        let answer: string
        try {
          answer = await torrentsApi.add(built.options)
        } catch (e) {
          // "Nothing added": a 200 "Fails." before Web API 2.14, a 409 since (with or without that text).
          if (!(e instanceof ApiError && (e.status === 409 || e.message.trim() === 'Fails.'))) throw e
          answer = 'Fails.'
        }
        const res = parseAddResult(answer)
        if (!res.ok) {
          setError(t('actions.add_failed'))
          return false
        }
        outcome = addOutcome(res, count())
        setMemory({ category: form.category, sequential: form.sequential, firstLast: form.firstLast, more: more() })
        if (!form.autoTMM) pushRecentPath(form.savePath)
      },
      () => close(outcome),
    )

    // ---- Drag and drop: .torrent files and links, anywhere on the dialog ----
    const stopDrag = (e: DragEvent) => {
      e.preventDefault()
      e.stopPropagation()
    }
    const onDrop = (e: DragEvent) => {
      stopDrag(e)
      dragDepth = 0
      setDragging(false)
      const dt = e.dataTransfer
      if (!dt) return
      if (dt.files?.length) void ingest([...dt.files])
      else appendLinks(extractLinks(dt.getData('text/uri-list') || dt.getData('text/plain')))
    }

    if (input.files?.length) void ingest(input.files)
    const take = (extra: AddInput) => {
      if (extra.files?.length) void ingest(extra.files)
      if (extra.urls) appendLinks(extractLinks(extra.urls))
    }
    intake = take
    onCleanup(() => {
      closed = true
      if (intake === take) intake = null
    })

    return (
      <Dialog
        open
        width={620}
        title={t('actions.add_title')}
        onClose={() => close(null)}
        onConfirm={() => void submit()}
        footer={
          <DialogFoot
            error={error()}
            busy={busy()}
            okText={count() > 1 ? t('actions.add_n', { n: count() }) : t('actions.add_ok')}
            okDisabled={count() === 0 || parsing()}
            onCancel={() => close(null)}
            onOk={() => void submit()}
          />
        }
      >
        <div
          class="ta-add"
          classList={{ 'ta-drop-over': dragging() }}
          onDragEnter={(e) => {
            stopDrag(e)
            dragDepth++
            setDragging(true)
          }}
          onDragOver={(e) => {
            stopDrag(e)
            if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy'
          }}
          onDragLeave={(e) => {
            stopDrag(e)
            dragDepth = Math.max(0, dragDepth - 1)
            if (dragDepth === 0) setDragging(false)
          }}
          onDrop={onDrop}
        >
          <div class="ta-links-head">
            <label for={ids.links} class="ta-links-lb">
              {t('actions.links_label')}
            </label>
            <button type="button" class="ta-link-btn" disabled={busy()} onClick={() => fileInput.click()}>
              <Icon name="file" size={14} />
              {t('actions.pick_files')}
            </button>
          </div>
          <textarea
            id={ids.links}
            class="ta-links"
            value={text()}
            placeholder={t('actions.links_ph')}
            spellcheck={false}
            autocomplete="off"
            disabled={busy()}
            onInput={(e) => {
              setText(e.currentTarget.value)
              setError('')
            }}
            onKeyDown={(e) => {
              if ((e.ctrlKey || e.metaKey) && e.key === 'Enter' && !e.isComposing) {
                e.preventDefault()
                void submit()
              }
            }}
          />
          {/* After the textarea, so the dialog's first focus lands in the links field. */}
          <input
            ref={fileInput}
            type="file"
            class="ta-file-in"
            accept=".torrent,application/x-bittorrent"
            multiple
            tabindex="-1"
            aria-hidden="true"
            onChange={(e) => {
              const picked = e.currentTarget.files
              if (picked?.length) void ingest([...picked])
              e.currentTarget.value = ''
            }}
          />
          <div class="ta-hint">
            <span>{t('actions.links_hint')}</span>
            <Show when={count() > 0}>
              <span class="ta-hint-n">
                {knownSize() !== null
                  ? t('actions.add_summary', { n: count(), size: formatSize(knownSize()!) })
                  : t('actions.add_count', { n: count() })}
              </span>
            </Show>
          </div>
          <Show when={badLinks() > 0}>
            <p class="ta-warn">{t('actions.bad_links', { n: badLinks() })}</p>
          </Show>
          <Show when={dropNote()}>
            <p class="ta-warn">{dropNote()}</p>
          </Show>

          <Show when={files.length > 0 || links().length > 0}>
            <ul class="ta-items" aria-label={t('actions.items')}>
              <For each={files}>
                {(f) => (
                  <li class="ta-item" classList={{ bad: !!f.error }}>
                    <Icon name="file" size={14} />
                    <span class="ta-item-name" title={f.meta?.name || f.file.name}>
                      {f.meta?.name || f.file.name}
                    </span>
                    <Show when={exists(f.meta?.id)}>
                      <span class="ta-flag">{t('actions.exists')}</span>
                    </Show>
                    <span class="ta-item-meta">
                      {f.parsing
                        ? t('common.loading')
                        : (f.error ?? `${formatSize(f.meta!.size)} · ${t('actions.n_files', { n: f.meta!.files })}`)}
                    </span>
                    <IconButton
                      icon="close"
                      variant="ghost"
                      label={t('actions.remove_item', { name: f.file.name })}
                      disabled={busy()}
                      onClick={() => removeFile(f.key)}
                    />
                  </li>
                )}
              </For>
              <For each={links()}>
                {(l) => (
                  <li class="ta-item" classList={{ bad: l.kind === 'invalid' }}>
                    <Icon name={l.kind === 'http' || l.kind === 'bc' ? 'link' : 'magnet'} size={14} />
                    <span class="ta-item-name" title={l.line}>
                      {l.name ?? l.line}
                    </span>
                    <Show when={exists(l.id)}>
                      <span class="ta-flag">{t('actions.exists')}</span>
                    </Show>
                    <span class="ta-item-meta">{l.size !== undefined ? formatSize(l.size) : t(KIND_KEYS[l.kind])}</span>
                  </li>
                )}
              </For>
            </ul>
          </Show>

          <div class="ta-form ta-sec">
            <label class="ta-k" for={ids.tmm}>
              {t('actions.tmm')}
            </label>
            <div class="ta-v">
              <Select
                id={ids.tmm}
                value={form.autoTMM ? 'auto' : 'manual'}
                options={[
                  { value: 'manual', label: t('actions.tmm_manual') },
                  { value: 'auto', label: t('actions.tmm_auto') },
                ]}
                onChange={(v) => update('autoTMM', v === 'auto')}
              />
            </div>

            <label class="ta-k" for={ids.save}>
              {t('actions.save_path')}
            </label>
            <div class="ta-v ta-v-col">
              <PathInput
                id={ids.save}
                value={shownSavePath()}
                disabled={form.autoTMM}
                suggestions={pathSuggestions()}
                onInput={(v) => update('savePath', v)}
              />
              <Show when={!form.autoTMM}>
                <Checkbox
                  label={t('actions.use_download_path')}
                  checked={form.useDownloadPath}
                  onChange={(v) => update('useDownloadPath', v)}
                />
                <Show when={form.useDownloadPath}>
                  <PathInput
                    id={ids.dlPath}
                    aria-label={t('actions.download_path')}
                    value={form.downloadPath}
                    suggestions={recentPaths()}
                    onInput={(v) => update('downloadPath', v)}
                  />
                </Show>
              </Show>
            </div>

            <label class="ta-k" for={ids.category}>
              {t('actions.category')}
            </label>
            <div class="ta-v">
              <Select id={ids.category} value={form.category} options={categoryOptions()} onChange={setCategory} />
              <Button icon="plus" onClick={() => void newCategory()}>
                {t('actions.new')}
              </Button>
            </div>

            <span class="ta-k" id={ids.tags}>
              {t('actions.tags')}
            </span>
            <div class="ta-v">
              <TagPicker labelledBy={ids.tags} value={form.tags} onChange={(v) => update('tags', v)} />
            </div>

            <label class="ta-k" for={ids.rename}>
              {t('actions.rename_to')}
            </label>
            <div class="ta-v">
              <TextInput
                id={ids.rename}
                value={count() === 1 ? form.rename : ''}
                disabled={count() !== 1}
                placeholder={count() > 1 ? t('actions.rename_single') : singleName()}
                autocomplete="off"
                onInput={(v) => update('rename', v)}
              />
            </div>

            <label class="ta-k" for={ids.layout}>
              {t('actions.content_layout')}
            </label>
            <div class="ta-v">
              <Select
                id={ids.layout}
                value={form.contentLayout}
                options={CONTENT_LAYOUTS.map((v) => ({ value: v, label: t(LAYOUT_KEYS[v]) }))}
                onChange={(v) => update('contentLayout', v as ContentLayout)}
              />
            </div>

            <label class="ta-k" for={ids.stop}>
              {t('actions.stop_condition')}
            </label>
            <div class="ta-v">
              <Select
                id={ids.stop}
                value={form.stopCondition}
                disabled={!form.start}
                options={STOP_CONDITIONS.map((v) => ({ value: v, label: t(STOP_KEYS[v]) }))}
                onChange={(v) => update('stopCondition', v as StopCondition)}
              />
            </div>
          </div>

          <div class="ta-checks">
            <Checkbox label={t('actions.start_torrent')} checked={form.start} onChange={(v) => update('start', v)} />
            <Checkbox label={t('actions.top_of_queue')} checked={form.topOfQueue} onChange={(v) => update('topOfQueue', v)} />
            {/* qBittorrent 5.3 (API 2.16) calls it seed mode: files taken as complete, pieces checked when first asked for. */}
            <Show
              when={seedMode}
              fallback={<Checkbox label={t('actions.skip_check')} checked={form.skipChecking} onChange={(v) => update('skipChecking', v)} />}
            >
              <span class="ta-check-hint" title={t('actions.seed_mode_hint')}>
                <Checkbox
                  label={t('actions.seed_mode')}
                  aria-describedby={ids.seedHint}
                  checked={form.skipChecking}
                  onChange={(v) => update('skipChecking', v)}
                />
                <span id={ids.seedHint} class="ta-sr">
                  {t('actions.seed_mode_hint')}
                </span>
              </span>
            </Show>
            <Checkbox label={t('actions.sequential')} checked={form.sequential} onChange={(v) => update('sequential', v)} />
            <Checkbox label={t('actions.first_last')} checked={form.firstLast} onChange={(v) => update('firstLast', v)} />
          </div>

          <button type="button" class="ta-more" aria-expanded={more()} aria-controls={ids.more} onClick={() => setMore((v) => !v)}>
            <Icon name="chevron-right" size={12} />
            {t('actions.more_options')}
          </button>
          <Show when={more()}>
            <div class="ta-form" id={ids.more}>
              <label class="ta-k" for={ids.dlLimit}>
                {t('actions.dl_limit')}
              </label>
              <div class="ta-v">
                <LimitInput id={ids.dlLimit} value={form.dlLimit} invalid={bad() === 'dl_limit'} onInput={(v) => update('dlLimit', v)} />
              </div>
              <label class="ta-k" for={ids.upLimit}>
                {t('actions.ul_limit')}
              </label>
              <div class="ta-v">
                <LimitInput id={ids.upLimit} value={form.upLimit} invalid={bad() === 'ul_limit'} onInput={(v) => update('upLimit', v)} />
              </div>
              <span class="ta-k" id={ids.share}>
                {t('actions.share_limits')}
              </span>
              <div class="ta-v" role="group" aria-labelledby={ids.share}>
                <ShareLimitsFields
                  form={form.share}
                  inactive={apiAtLeast('2.9.2')}
                  showAction={apiAtLeast('2.12.0')}
                  showLimitsMode={apiAtLeast('2.15.3')}
                  invalid={shareError(bad())}
                  onChange={(patch) => update('share', { ...form.share, ...patch })}
                />
              </div>
            </div>
          </Show>
        </div>
      </Dialog>
    )
  })
}
