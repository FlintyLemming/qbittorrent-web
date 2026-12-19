import { createMemo, createSignal, For, Show } from 'solid-js'
import { t } from '~/i18n'
import { splitTagInput } from '~/lib/torrent'
import { tagList } from '~/state/sync'
import { Icon } from './Icon'

const byName = (a: string, b: string) => a.localeCompare(b, undefined, { numeric: true })

/**
 * Tags to give torrents (the add dialog, RSS rules): the server's tags as toggle chips, and a field for new ones (comma-separated; Enter or
 * leaving the field adds them, ticked).
 */
export function TagPicker(props: { value: readonly string[]; onChange: (tags: string[]) => void; labelledBy?: string; disabled?: boolean }) {
  const [draft, setDraft] = createSignal('')
  const all = createMemo(() => [...new Set([...tagList(), ...props.value])].sort(byName))
  const on = (tag: string) => props.value.includes(tag)
  const toggle = (tag: string) => props.onChange(on(tag) ? props.value.filter((x) => x !== tag) : [...props.value, tag])
  const addDraft = () => {
    const names = splitTagInput(draft())
    setDraft('')
    if (names.length) props.onChange([...new Set([...props.value, ...names])])
  }
  return (
    <div class="tag-picker" role="group" aria-labelledby={props.labelledBy}>
      <For each={all()}>
        {(tag) => (
          <button type="button" class="chip" aria-pressed={on(tag)} disabled={props.disabled} onClick={() => toggle(tag)}>
            <Show when={on(tag)}>
              <Icon name="check" size={12} />
            </Show>
            <span>{tag}</span>
          </button>
        )}
      </For>
      <input
        class="input tag-picker-new"
        value={draft()}
        placeholder={t('common.new_tags_ph')}
        aria-label={t('common.new_tag')}
        autocomplete="off"
        disabled={props.disabled}
        onInput={(e) => setDraft(e.currentTarget.value)}
        onBlur={addDraft}
        onKeyDown={(e) => {
          // Enter adds the tag here; the dialog must not take it as OK.
          if (e.key !== 'Enter' || e.isComposing) return
          e.preventDefault()
          e.stopPropagation()
          addDraft()
        }}
      />
    </div>
  )
}
