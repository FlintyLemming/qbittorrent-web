import { createMemo, createSignal, For, Show } from 'solid-js'
import { createStore } from 'solid-js/store'
import { t } from '~/i18n'
import { splitTagInput } from '~/lib/torrent'
import { tagList } from '~/state/sync'
import { Button } from '~/ui/Button'
import { createSubmit, Dialog, DialogFoot, openModal } from '~/ui/Dialog'
import { Checkbox, TextInput } from '~/ui/Field'
import { SearchBox } from '~/ui/SearchBox'
import { nextTri, tagChanges, tagStates, type Tri } from './names'
import { Subject } from './parts'

/** What the tags dialog asks the server to do. `created` are new tags typed in the dialog (to be created first). */
export interface TagEdit {
  add: string[]
  remove: string[]
  created: string[]
}

const byName = (a: string, b: string) => a.localeCompare(b, undefined, { numeric: true })

/**
 * Tags of a selection as tri-state boxes: ticked (every torrent has it), dash (some have it), empty. A click goes on → off
 * (→ back to dash for a tag only some had). New tags can be typed in and start ticked. Resolves to whether anything was sent.
 */
export function tagsDialog(o: {
  names: readonly string[]
  /** Each selected torrent's tags. */
  tagLists: readonly (readonly string[])[]
  submit: (edit: TagEdit) => Promise<void>
}): Promise<boolean> {
  return openModal<boolean>((done) => {
    const initial = tagStates(o.tagLists, tagList())
    const [state, setState] = createStore<Record<string, Tri>>({ ...initial })
    const [created, setCreated] = createSignal<string[]>([])
    const [draft, setDraft] = createSignal('')
    const [filter, setFilter] = createSignal('')
    const all = createMemo(() => [...new Set([...tagList(), ...created()])].sort(byName))
    const shown = createMemo(() => {
      const f = filter().trim().toLowerCase()
      return f ? all().filter((tag) => tag.toLowerCase().includes(f)) : all()
    })

    const { busy, error, setError, submit } = createSubmit(
      async () => {
        if (draft().trim()) addDraft() // typed but not yet added: OK means "with this one"
        const { add, remove } = tagChanges(initial, state)
        if (!add.length && !remove.length) return
        const known = new Set(tagList())
        await o.submit({ add, remove, created: created().filter((tag) => add.includes(tag) && !known.has(tag)) })
      },
      () => done(true),
    )

    const toggle = (tag: string) => {
      setState(tag, nextTri(state[tag] ?? 'none', initial[tag] ?? 'none'))
      setError('')
    }
    /** Enter in the filter flips the one tag left and clears the filter (a second Enter is OK); it never sends a half-typed filter. */
    const filterKey = (e: KeyboardEvent) => {
      if (e.key !== 'Enter' || e.isComposing || !filter().trim()) return
      e.preventDefault()
      e.stopPropagation()
      const only = shown().length === 1 ? shown()[0]! : undefined
      if (!only) return
      toggle(only)
      setFilter('')
    }

    const addDraft = () => {
      const names = splitTagInput(draft())
      if (!names.length) return
      const known = new Set(all())
      setCreated((l) => [...l, ...names.filter((n) => !known.has(n))])
      for (const n of names) setState(n, 'all')
      setDraft('')
      setFilter('')
      setError('')
    }

    return (
      <Dialog
        open
        title={t('actions.tags_title')}
        width={460}
        onClose={() => done(false)}
        onConfirm={() => void submit()}
        footer={<DialogFoot error={error()} busy={busy()} onCancel={() => done(false)} onOk={() => void submit()} />}
      >
        <Subject names={o.names} />
        <Show when={all().length > 10}>
          <SearchBox class="ta-filter" value={filter()} onInput={setFilter} onKeyDown={filterKey} placeholder={t('actions.filter_tags')} />
        </Show>
        <div class="ta-pick" role="group" aria-label={t('actions.tags')}>
          <For each={shown()}>
            {(tag) => (
              <div class="ta-pick-row">
                <Checkbox
                  label={tag}
                  checked={state[tag] === 'all'}
                  indeterminate={state[tag] === 'some'}
                  onChange={() => toggle(tag)}
                />
              </div>
            )}
          </For>
          <Show when={!shown().length}>
            <p class="ta-pick-empty">{filter() ? t('actions.no_match') : t('actions.no_tags')}</p>
          </Show>
        </div>
        <div class="ta-inline">
          <TextInput
            value={draft()}
            placeholder={t('common.new_tags_ph')}
            aria-label={t('common.new_tag')}
            autocomplete="off"
            onInput={setDraft}
            onKeyDown={(e) => {
              // Enter adds the tag; it must not reach the dialog (OK).
              if (e.key !== 'Enter' || e.isComposing) return
              e.preventDefault()
              e.stopPropagation()
              addDraft()
            }}
          />
          <Button icon="plus" disabled={!draft().trim()} onClick={addDraft}>
            {t('common.add')}
          </Button>
        </div>
      </Dialog>
    )
  })
}
