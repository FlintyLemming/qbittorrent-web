import { For, Show } from 'solid-js'
import { Icon, type IconName } from './Icon'

export interface SegmentItem<T extends string> {
  value: T
  label?: string
  count?: number
  icon?: IconName
  /** Tooltip; also the accessible name of icon-only items. */
  title?: string
}

/** Bordered button group with one active segment (view switch, task filter). */
export function Segmented<T extends string>(props: {
  value: T
  items: SegmentItem<T>[]
  onChange: (value: T) => void
  label?: string
}) {
  return (
    <div class="seg" role="group" aria-label={props.label}>
      <For each={props.items}>
        {(item) => (
          <button
            type="button"
            class="seg-item"
            classList={{ on: item.value === props.value, 'seg-icon': !item.label }}
            aria-pressed={item.value === props.value}
            title={item.title}
            aria-label={item.label ? undefined : item.title}
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => props.onChange(item.value)}
          >
            <Show when={item.icon}>{(name) => <Icon name={name()} size={14} />}</Show>
            {item.label}
            <Show when={item.count !== undefined}>
              <span class="n">{item.count}</span>
            </Show>
          </button>
        )}
      </For>
    </div>
  )
}
