import { createRenderEffect, For, onMount, Show, splitProps, type JSX } from 'solid-js'
import { Icon } from './Icon'

type InputRef = HTMLInputElement | ((el: HTMLInputElement) => void)

/**
 * Single-line text field. Other native input attributes (type, disabled,
 * name, autocomplete, onKeyDown, aria-*) pass through.
 */
export function TextInput(
  props: Omit<JSX.InputHTMLAttributes<HTMLInputElement>, 'value' | 'onInput' | 'ref'> & {
    value: string
    onInput: (value: string) => void
    mono?: boolean
    ref?: InputRef
  },
) {
  const [local, rest] = splitProps(props, ['value', 'onInput', 'mono', 'autofocus', 'ref', 'class'])
  let el!: HTMLInputElement
  // The native attribute only works on first page load, not for fields that mount later (dialogs).
  onMount(() => local.autofocus && el.focus())
  return (
    <input
      type="text"
      {...rest}
      ref={(e) => {
        el = e
        if (typeof local.ref === 'function') local.ref(e)
      }}
      class={['input', local.mono ? 'mono' : '', local.class ?? ''].filter(Boolean).join(' ')}
      value={local.value}
      onInput={(e) => local.onInput(e.currentTarget.value)}
    />
  )
}

export function Select(props: {
  value: string
  options: { value: string; label: string; disabled?: boolean }[]
  onChange: (value: string) => void
  disabled?: boolean
  'aria-label'?: string
  'aria-describedby'?: string
  'aria-invalid'?: 'true'
  id?: string
  tabindex?: number
}) {
  return (
    <span class="select">
      <select
        id={props.id}
        aria-label={props['aria-label']}
        aria-describedby={props['aria-describedby']}
        aria-invalid={props['aria-invalid']}
        tabindex={props.tabindex}
        disabled={props.disabled}
        onChange={(e) => {
          props.onChange(e.currentTarget.value)
          e.currentTarget.value = props.value // stay controlled if the parent kept the old value
        }}
      >
        <For each={props.options}>{(o) => <option value={o.value} selected={o.value === props.value} disabled={o.disabled}>{o.label}</option>}</For>
      </select>
      <Icon name="chevron-down" size={12} />
    </span>
  )
}

function Labelled(props: { input: JSX.Element; label?: string; disabled?: boolean }) {
  return (
    <label class="check" classList={{ disabled: props.disabled }}>
      {props.input}
      <Show when={props.label}>
        <span>{props.label}</span>
      </Show>
    </label>
  )
}

export function Checkbox(props: {
  checked: boolean
  indeterminate?: boolean
  onChange: (checked: boolean) => void
  label?: string
  disabled?: boolean
  /** Accessible name when there is no visible label (a table cell). */
  'aria-label'?: string
  'aria-describedby'?: string
}) {
  const input = (
    <input
      type="checkbox"
      class="ck"
      aria-label={props['aria-label']}
      aria-describedby={props['aria-describedby']}
      checked={props.checked}
      disabled={props.disabled}
      onChange={(e) => {
        const el = e.currentTarget
        props.onChange(el.checked)
        el.checked = props.checked
        el.indeterminate = !!props.indeterminate
      }}
    />
  ) as HTMLInputElement
  createRenderEffect(() => (input.indeterminate = !!props.indeterminate))
  return <Labelled input={input} label={props.label} disabled={props.disabled} />
}

export function Radio(props: { checked: boolean; onChange: () => void; label: string; name?: string; disabled?: boolean }) {
  const input = (
    <input
      type="radio"
      class="rd"
      name={props.name}
      checked={props.checked}
      disabled={props.disabled}
      onChange={(e) => {
        props.onChange()
        e.currentTarget.checked = props.checked
      }}
    />
  )
  return <Labelled input={input} label={props.label} disabled={props.disabled} />
}

export function Switch(props: {
  checked: boolean
  onChange: (checked: boolean) => void
  label?: string
  disabled?: boolean
  'aria-label'?: string
  'aria-describedby'?: string
  'aria-invalid'?: 'true'
  id?: string
}) {
  const input = (
    <input
      type="checkbox"
      role="switch"
      class="sw"
      id={props.id}
      aria-label={props['aria-label']}
      aria-describedby={props['aria-describedby']}
      aria-invalid={props['aria-invalid']}
      checked={props.checked}
      disabled={props.disabled}
      onChange={(e) => {
        const el = e.currentTarget
        props.onChange(el.checked)
        el.checked = props.checked
      }}
    />
  )
  return <Labelled input={input} label={props.label} disabled={props.disabled} />
}
