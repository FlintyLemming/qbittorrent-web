import { Show, splitProps, type JSX, type ParentProps } from 'solid-js'
import { Icon, type IconName } from './Icon'

export type ButtonVariant = 'default' | 'primary' | 'danger' | 'ghost'
type NativeButton = Omit<JSX.ButtonHTMLAttributes<HTMLButtonElement>, 'children'>

const classes = (variant: ButtonVariant | undefined, extra: string | undefined, base = 'btn') =>
  [base, variant && variant !== 'default' ? variant : '', extra ?? ''].filter(Boolean).join(' ')

/**
 * Icon + text button. Other native button attributes (disabled, title, type,
 * aria-*) pass through; `type` defaults to "button".
 */
export function Button(props: ParentProps<NativeButton & { variant?: ButtonVariant; icon?: IconName; caret?: boolean }>) {
  const [local, rest] = splitProps(props, ['variant', 'icon', 'caret', 'children', 'class'])
  return (
    <button type="button" {...rest} class={classes(local.variant, local.class)}>
      <Show when={local.icon}>{(name) => <Icon name={name()} size={14} />}</Show>
      {local.children}
      <Show when={local.caret}>
        <Icon name="chevron-down" size={12} />
      </Show>
    </button>
  )
}

/** Square icon-only button; `label` is its native tooltip and its accessible name, unless a fuller `aria-label` is given. */
export function IconButton(props: NativeButton & { icon: IconName; label: string; variant?: ButtonVariant }) {
  const [local, rest] = splitProps(props, ['icon', 'label', 'variant', 'class', 'aria-label'])
  return (
    <button type="button" title={local.label} {...rest} aria-label={local['aria-label'] ?? local.label} class={classes(local.variant, local.class, 'btn icon-btn')}>
      <Icon name={local.icon} size={local.variant === 'ghost' ? 16 : 14} />
    </button>
  )
}
