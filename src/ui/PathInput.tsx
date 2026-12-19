import { createSignal, createUniqueId, For, onCleanup, Show } from 'solid-js'
import { Portal } from 'solid-js/web'
import * as appApi from '~/api/app'
import type { DirectoryMode } from '~/api/types'
import { apiAtLeast } from '~/api/version'
import { completions, splitForCompletion } from '~/lib/paths'
import { TextInput } from './Field'

/** app/getDirectoryContent arrived with qBittorrent 5.0 (Web API 2.11). */
const canList = (): boolean => apiAtLeast('2.11.0')

const MAX_ITEMS = 50

/**
 * A path on the qBittorrent host, with completion: folders of what is typed so far (5.0+; older servers and folders that
 * cannot be listed just offer nothing) and `suggestions` (recent paths, the default) that start with it. ↓/↑ move through
 * the list, Enter or a click takes a folder and lists the next level, Esc closes the list without closing the dialog.
 */
export function PathInput(props: {
  value: string
  onInput: (value: string) => void
  id?: string
  disabled?: boolean
  placeholder?: string
  'aria-label'?: string
  'aria-describedby'?: string
  invalid?: boolean
  suggestions?: readonly string[]
  /** What to list: folders (the default), files ('files', a certificate) or both. */
  mode?: DirectoryMode
}) {
  const listId = createUniqueId()
  const [items, setItems] = createSignal<string[]>([])
  const [open, setOpen] = createSignal(false)
  const [active, setActive] = createSignal(-1)
  const [rect, setRect] = createSignal<DOMRect | null>(null)
  const cache = new Map<string, Promise<string[]>>()
  let input!: HTMLInputElement
  let timer: ReturnType<typeof setTimeout> | undefined
  let seq = 0

  /** Files are offered too ('files' / 'all'): folders are always listed, so the user can walk down to the file. */
  const wantFiles = () => props.mode === 'files' || props.mode === 'all'
  const listDir = (dir: string, kind: 'dirs' | 'files'): Promise<string[]> => {
    const key = kind + '\0' + dir
    let p = cache.get(key)
    if (!p) {
      p = appApi.directoryContent(dir, kind).catch(() => [])
      cache.set(key, p)
    }
    return p
  }
  const isFolder = (path: string) => path.endsWith('/') || path.endsWith('\\')

  const close = () => {
    setOpen(false)
    setActive(-1)
  }

  /** Recomputes the list for `value`; answers that arrive after a newer request are dropped. */
  const refresh = async (value: string) => {
    const id = ++seq
    const typed = value.trim().toLowerCase()
    const own = (props.suggestions ?? []).filter((s) => s && s.toLowerCase().startsWith(typed) && s !== value)
    const parts = canList() ? splitForCompletion(value) : null
    const [dirs, files] = parts
      ? await Promise.all([listDir(parts.dir, 'dirs'), wantFiles() ? listDir(parts.dir, 'files') : Promise.resolve([])])
      : [[], []]
    const listed = parts
      ? [...completions(dirs, parts.dir, parts.leaf), ...completions(files, parts.dir, parts.leaf, false)].filter((p) => p !== value)
      : []
    if (id !== seq) return
    const next = [...new Set([...listed, ...own])].slice(0, MAX_ITEMS)
    setItems(next)
    setActive(-1)
    if (next.length && document.activeElement === input) {
      setRect(input.getBoundingClientRect())
      setOpen(true)
    } else close()
  }

  const schedule = (value: string) => {
    clearTimeout(timer)
    timer = setTimeout(() => void refresh(value), 180)
  }

  const pick = (path: string) => {
    props.onInput(path)
    input.focus()
    if (isFolder(path)) void refresh(path) // the next level
    else close() // a file: done
  }

  // Follow the field while the dialog's body scrolls or the window changes size.
  const place = () => {
    if (open()) setRect(input.getBoundingClientRect())
  }
  window.addEventListener('resize', place)
  document.addEventListener('scroll', place, true)
  onCleanup(() => {
    clearTimeout(timer)
    seq++
    window.removeEventListener('resize', place)
    document.removeEventListener('scroll', place, true)
  })

  const onKeyDown = (e: KeyboardEvent) => {
    if (e.isComposing) return
    const n = items().length
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault()
      if (!open()) {
        void refresh(props.value)
        return
      }
      if (!n) return
      const d = e.key === 'ArrowDown' ? 1 : -1
      setActive((i) => (i < 0 ? (d > 0 ? 0 : n - 1) : (i + d + n) % n))
    } else if (e.key === 'Enter' && open() && active() >= 0) {
      // Takes the highlighted folder; the dialog's own Enter (OK) must not see this one.
      e.preventDefault()
      e.stopPropagation()
      pick(items()[active()]!)
    } else if (e.key === 'Escape' && open()) {
      e.preventDefault()
      e.stopPropagation()
      close()
    }
  }

  return (
    <span class="path-input">
      <TextInput
        ref={(el) => (input = el)}
        id={props.id}
        mono
        value={props.value}
        disabled={props.disabled}
        placeholder={props.placeholder}
        spellcheck={false}
        autocomplete="off"
        role="combobox"
        aria-label={props['aria-label']}
        aria-describedby={props['aria-describedby']}
        aria-invalid={props.invalid ? 'true' : undefined}
        aria-autocomplete="list"
        aria-expanded={open()}
        aria-controls={listId}
        aria-activedescendant={open() && active() >= 0 ? `${listId}-${active()}` : undefined}
        onInput={(v) => {
          props.onInput(v)
          schedule(v)
        }}
        onBlur={() => {
          clearTimeout(timer)
          seq++
          close()
        }}
        onKeyDown={onKeyDown}
      />
      <Portal>
        <Show when={open() && rect()}>
          {(r) => (
            <ul
              id={listId}
              class="path-list"
              role="listbox"
              style={{ left: `${r().left}px`, top: `${r().bottom + 2}px`, width: `${Math.max(r().width, 220)}px` }}
              // Keeps the focus (and so the list) in the field while an entry is clicked.
              onMouseDown={(e) => e.preventDefault()}
            >
              <For each={items()}>
                {(path, i) => (
                  <li
                    id={`${listId}-${i()}`}
                    class="path-opt"
                    classList={{ on: active() === i() }}
                    role="option"
                    aria-selected={active() === i()}
                    title={path}
                    onPointerEnter={(e) => e.pointerType === 'mouse' && setActive(i())}
                    onClick={() => pick(path)}
                  >
                    {path}
                  </li>
                )}
              </For>
            </ul>
          )}
        </Show>
      </Portal>
    </span>
  )
}
