import { Index, Show } from 'solid-js'
import { Icon, type IconName } from './Icon'

export interface TabItem<T extends string> {
  value: T
  label: string
  /** id of the role="tabpanel" this tab shows (aria-controls); the tab itself gets the id "<panel>-tab". */
  panel?: string
  icon?: IconName
  count?: number
}

/**
 * Underlined tab strip (the top bar's tab look, smaller): the details panel's tabs, the log's views. Arrow keys move
 * between tabs (roving tabindex), as a tablist does.
 */
export function Tabs<T extends string>(props: {
  value: T
  items: TabItem<T>[]
  onChange: (value: T) => void
  label?: string
  class?: string
}) {
  const onKey = (e: KeyboardEvent) => {
    if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return
    e.preventDefault()
    const i = props.items.findIndex((x) => x.value === props.value)
    const n = props.items.length
    const next = props.items[(i + (e.key === 'ArrowRight' ? 1 : n - 1)) % n]!
    // Taken now: with Solid's delegated events currentTarget is no longer this strip once the microtask runs.
    const strip = e.currentTarget as HTMLElement
    props.onChange(next.value)
    queueMicrotask(() => strip.querySelector<HTMLElement>('.tab.on')?.focus())
  }
  return (
    <div class={['tabs', props.class ?? ''].filter(Boolean).join(' ')} role="tablist" aria-label={props.label} onKeyDown={onKey}>
      <Index each={props.items}>
        {(it) => (
          <button
            type="button"
            role="tab"
            class="tab"
            id={it().panel ? `${it().panel}-tab` : undefined}
            classList={{ on: it().value === props.value }}
            aria-selected={it().value === props.value}
            aria-controls={it().panel}
            tabindex={it().value === props.value ? 0 : -1}
            onClick={() => props.onChange(it().value)}
          >
            <Show when={it().icon}>{(n) => <Icon name={n()} size={14} />}</Show>
            <span>{it().label}</span>
            <Show when={it().count !== undefined}>
              <span class="tab-n">{it().count}</span>
            </Show>
          </button>
        )}
      </Index>
    </div>
  )
}
