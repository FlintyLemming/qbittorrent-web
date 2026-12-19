import { createMemo, createSignal, createUniqueId, For, Show } from 'solid-js'
import * as torrentsApi from '~/api/torrents'
import { t } from '~/i18n'
import { categorySavePath } from '~/lib/paths'
import { pref } from '~/state/qbprefs'
import { categoryList, subcategoriesOn, sync, syncNow } from '~/state/sync'
import { Button } from '~/ui/Button'
import { createSubmit, Dialog, DialogFoot, openModal } from '~/ui/Dialog'
import { Select, TextInput } from '~/ui/Field'
import { PathInput } from '~/ui/PathInput'
import { SearchBox } from '~/ui/SearchBox'
import { editCategory } from './categoryRequests'
import { categoryRows, validCategoryName } from './names'
import { Subject } from './parts'
import { pushRecentPath, recentPaths } from './recent'

type DownloadPathMode = 'default' | 'yes' | 'no'

/** A category's download path as maindata gives it: null / absent = the default, false = off, a string = its own. */
function downloadPathMode(v: unknown): DownloadPathMode {
  if (v === false) return 'no'
  return typeof v === 'string' ? 'yes' : 'default'
}

/**
 * Creates a category (optionally under `parent`) or edits one: save path and download path. A category cannot be renamed
 * through the API, so its name is fixed when editing. Resolves to the category's name, or null when cancelled.
 */
export function categoryEditDialog(o: { name?: string; parent?: string } = {}): Promise<string | null> {
  return openModal<string | null>((done) => {
    const ids = { name: createUniqueId(), save: createUniqueId(), dl: createUniqueId(), dlPath: createUniqueId() }
    const editing = o.name !== undefined
    const cat = editing ? sync.categories[o.name!] : undefined
    const [name, setName] = createSignal(o.name ?? (o.parent ? `${o.parent}/` : ''))
    const [savePath, setSavePath] = createSignal(cat?.savePath ?? '')
    const [dlMode, setDlMode] = createSignal<DownloadPathMode>(downloadPathMode(cat?.download_path))
    const [dlPath, setDlPath] = createSignal(typeof cat?.download_path === 'string' ? cat.download_path : '')
    const defaultSave = () => categorySavePath({ name: name().trim() || '…', savePath: '' }, pref('save_path', ''))
    // Editing: the name cannot change (its field is disabled), so the dialog's first focus is the save path.

    /** The field OK found not valid, marked as such. */
    const [bad, setBad] = createSignal<'name' | 'dl' | null>(null)
    const refuse = (field: 'name' | 'dl', msg: string) => {
      setBad(field)
      setError(msg)
      return false as const
    }
    const { busy, error, setError, submit } = createSubmit(
      async () => {
        const n = name().trim()
        if (!validCategoryName(n)) return refuse('name', t('actions.bad_category'))
        if (!editing && sync.categories[n]) return refuse('name', t('actions.category_exists'))
        if (dlMode() === 'yes' && !dlPath().trim()) return refuse('dl', t('actions.need_download_path'))
        const dl = dlMode() === 'default' ? undefined : dlMode() === 'no' ? '' : dlPath().trim()
        const save = savePath().trim()
        if (editing) await editCategory(n, save, dl, downloadPathMode(cat?.download_path) !== 'default')
        else await torrentsApi.createCategory(n, save, dl)
        if (save) pushRecentPath(save)
        await syncNow()
      },
      () => done(name().trim()),
    )
    const change = <T,>(set: (v: T) => void) => (v: T) => {
      set(v)
      setError('')
      setBad(null)
    }

    return (
      <Dialog
        open
        title={editing ? t('actions.category_edit_title') : o.parent ? t('actions.subcategory_title') : t('actions.category_new_title')}
        width={500}
        onClose={() => done(null)}
        onConfirm={() => void submit()}
        footer={
          <DialogFoot
            error={error()}
            busy={busy()}
            okText={editing ? t('common.save') : t('actions.create')}
            onCancel={() => done(null)}
            onOk={() => void submit()}
          />
        }
      >
        <div class="ta-form">
          <label class="ta-k" for={ids.name}>
            {t('actions.category_name')}
          </label>
          <div class="ta-v">
            <TextInput
              id={ids.name}
              value={name()}
              disabled={editing}
              autocomplete="off"
              aria-invalid={bad() === 'name' ? 'true' : undefined}
              onInput={change(setName)}
            />
          </div>
          <label class="ta-k" for={ids.save}>
            {t('actions.save_path')}
          </label>
          <div class="ta-v">
            <PathInput id={ids.save} value={savePath()} placeholder={defaultSave()} suggestions={recentPaths()} onInput={change(setSavePath)} />
          </div>
          <label class="ta-k" for={ids.dl}>
            {t('actions.download_path')}
          </label>
          <div class="ta-v ta-v-col">
            <Select
              id={ids.dl}
              value={dlMode()}
              options={[
                { value: 'default', label: t('actions.dl_path_default') },
                { value: 'yes', label: t('actions.dl_path_yes') },
                { value: 'no', label: t('actions.dl_path_no') },
              ]}
              onChange={(v) => change(setDlMode)(v as DownloadPathMode)}
            />
            <Show when={dlMode() === 'yes'}>
              <PathInput
                id={ids.dlPath}
                aria-label={t('actions.download_path')}
                value={dlPath()}
                invalid={bad() === 'dl'}
                placeholder={pref('temp_path', '')}
                suggestions={recentPaths()}
                onInput={change(setDlPath)}
              />
            </Show>
          </div>
        </div>
        <p class="ta-note">{t('actions.category_path_note')}</p>
      </Dialog>
    )
  })
}

/**
 * Puts torrents in a category (or none): a radio list with the categories' paths, a filter when there are many, and
 * "New category…". Resolves to whether the category was set.
 */
export function setCategoryDialog(o: {
  names: readonly string[]
  /** The category the torrents share; undefined when they differ. */
  current?: string
  anyAuto: boolean
  submit: (category: string) => Promise<void>
}): Promise<boolean> {
  return openModal<boolean>((done) => {
    const group = createUniqueId()
    const [sel, setSel] = createSignal<string | undefined>(o.current)
    const [filter, setFilter] = createSignal('')
    const rows = createMemo(() => categoryRows(categoryList(), subcategoriesOn()))
    const shown = createMemo(() => {
      const f = filter().trim().toLowerCase()
      return f ? rows().filter((r) => r.name.toLowerCase().includes(f)) : rows()
    })
    const { busy, error, setError, submit } = createSubmit(
      async () => {
        const c = sel()
        if (c === undefined) {
          setError(t('actions.pick_category'))
          return false
        }
        await o.submit(c)
      },
      () => done(true),
    )
    const create = async () => {
      const name = await categoryEditDialog()
      if (name) {
        setFilter('')
        setSel(name)
        setError('')
      }
    }
    const pathOf = (name: string) => categorySavePath(sync.categories[name], pref('save_path', ''))
    const pick = (value: string) => {
      setSel(value)
      setError('')
    }
    // With no filter field, the dialog's first focus is the category the torrents are in (a radio group's own stop).
    /** Enter in the filter takes the one category left and clears the filter (a second Enter is OK); it never sends a half-typed filter. */
    const filterKey = (e: KeyboardEvent) => {
      if (e.key !== 'Enter' || e.isComposing || !filter().trim()) return
      e.preventDefault()
      e.stopPropagation()
      const only = shown().length === 1 ? shown()[0]! : undefined
      if (!only) return
      pick(only.name)
      setFilter('')
    }
    return (
      <Dialog
        open
        title={t('actions.set_category_title')}
        width={500}
        onClose={() => done(false)}
        onConfirm={() => void submit()}
        footer={
          <DialogFoot
            error={error()}
            busy={busy()}
            okDisabled={sel() === undefined}
            onCancel={() => done(false)}
            onOk={() => void submit()}
            start={
              <Button icon="plus" onClick={() => void create()}>
                {t('actions.new_category')}
              </Button>
            }
          />
        }
      >
        <Subject names={o.names} />
        <Show when={rows().length > 10}>
          <SearchBox class="ta-filter" value={filter()} onInput={setFilter} onKeyDown={filterKey} placeholder={t('actions.filter_categories')} />
        </Show>
        <div class="ta-pick" role="radiogroup" aria-label={t('actions.category')}>
          <Show when={!filter()}>
            <PickRadio group={group} checked={sel() === ''} label={t('actions.no_category')} depth={0} onPick={() => pick('')} />
          </Show>
          <For each={shown()}>
            {(r) => (
              <PickRadio
                group={group}
                checked={sel() === r.name}
                label={filter() ? r.name : r.label}
                depth={filter() ? 0 : r.depth}
                meta={pathOf(r.name)}
                onPick={() => pick(r.name)}
              />
            )}
          </For>
          <Show when={filter() && !shown().length}>
            <p class="ta-pick-empty">{t('actions.no_match')}</p>
          </Show>
        </div>
        <Show when={o.anyAuto}>
          <p class="ta-note">{t('actions.category_auto_note')}</p>
        </Show>
      </Dialog>
    )
  })
}

/** One row of the category list: a radio, the name (indented under its parent) and where its torrents go. */
function PickRadio(props: { group: string; checked: boolean; label: string; depth: number; meta?: string; onPick: () => void }) {
  return (
    <label class="ta-pick-row" style={{ 'padding-left': `${10 + props.depth * 18}px` }}>
      <input type="radio" class="rd" name={props.group} checked={props.checked} onChange={() => props.onPick()} />
      <span class="ta-pick-name">{props.label}</span>
      <Show when={props.meta}>
        <span class="ta-pick-meta" title={props.meta}>
          {props.meta}
        </span>
      </Show>
    </label>
  )
}
