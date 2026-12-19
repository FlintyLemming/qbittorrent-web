import { createSignal, For, Show } from 'solid-js'
import { render } from 'solid-js/web'

type Kind = 'info' | 'success' | 'error'
type Action = { label: string; onClick: () => void }
type Item = { id: number; kind: Kind; msg: string; action?: Action; timer: ReturnType<typeof setTimeout> }

const MAX = 3
const [items, setItems] = createSignal<Item[]>([])
let host: HTMLElement | null = null
let nextId = 1

function dismiss(id: number) {
  const it = items().find((x) => x.id === id)
  if (it) clearTimeout(it.timer)
  setItems((l) => l.filter((x) => x.id !== id))
}

function ensureHost() {
  if (host && document.body.contains(host)) return
  host = document.createElement('div')
  document.body.append(host)
  render(() => (
    <div class="toasts" role="status" aria-live="polite">
      <For each={items()}>
        {(it) => (
          <div class="toast" classList={{ error: it.kind === 'error' }}>
            <span class="toast-msg">{it.msg}</span>
            <Show when={it.action}>
              {(a) => (
                <button
                  type="button"
                  class="toast-action"
                  onClick={() => {
                    dismiss(it.id)
                    a().onClick()
                  }}
                >
                  {a().label}
                </button>
              )}
            </Show>
          </div>
        )}
      </For>
    </div>
  ), host)
}

/**
 * Puts the (empty) polite live region on the page ahead of the first notice: a region added together with its first text
 * is often not read out. Called at start-up.
 */
export const prepareToasts = (): void => ensureHost()

function push(kind: Kind, msg: string, action?: Action) {
  ensureHost()
  const id = nextId++
  const timer = setTimeout(() => dismiss(id), kind === 'error' ? 6000 : 4000)
  const dropped = items().slice(0, Math.max(0, items().length + 1 - MAX))
  dropped.forEach((d) => clearTimeout(d.timer))
  setItems((l) => [...l.slice(dropped.length), { id, kind, msg, action, timer }])
}

/** Bottom-left notices: at most 3 at a time, gone after 4s (errors 6s). */
export const toast = {
  info: (msg: string, action?: Action) => push('info', msg, action),
  success: (msg: string, action?: Action) => push('success', msg, action),
  error: (msg: string, action?: Action) => push('error', msg, action),
}
