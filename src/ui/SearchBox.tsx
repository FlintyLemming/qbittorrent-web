import { Show } from 'solid-js'
import { t } from '~/i18n'
import { Icon } from './Icon'

/** The toolbar's filter field (openlist-web's search box): magnifier, input, clear button. */
export function SearchBox(props: {
  value: string
  onInput: (v: string) => void
  placeholder: string
  width?: number
  class?: string
  onKeyDown?: (e: KeyboardEvent) => void
  ref?: (el: HTMLInputElement) => void
}) {
  let input!: HTMLInputElement
  return (
    <label class={['search', props.class ?? ''].filter(Boolean).join(' ')} style={props.width ? { width: `${props.width}px` } : undefined}>
      <Icon name="search" size={14} />
      <input
        ref={(el) => {
          input = el
          props.ref?.(el)
        }}
        type="search"
        value={props.value}
        placeholder={props.placeholder}
        aria-label={props.placeholder}
        onInput={(e) => props.onInput(e.currentTarget.value)}
        onKeyDown={(e) => {
          if (e.key === 'Escape' && props.value) {
            e.stopPropagation()
            props.onInput('')
          }
          props.onKeyDown?.(e)
        }}
      />
      <Show when={props.value}>
        <button
          type="button"
          class="search-clear"
          aria-label={t('common.clear')}
          title={t('common.clear')}
          onClick={() => {
            props.onInput('')
            input.focus()
          }}
        >
          <Icon name="close" size={12} />
        </button>
      </Show>
    </label>
  )
}
