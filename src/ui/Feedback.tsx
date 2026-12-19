import { createSignal, For, onCleanup, Show, type JSX, type ParentProps } from 'solid-js'
import { locale, t, template, type DictKey } from '~/i18n'
import { Button, IconButton } from './Button'
import { Icon } from './Icon'

/** Loading ring that only appears once loading has lasted `delay` ms (default 300). */
export function Spinner(props: { delay?: number }) {
  const [shown, setShown] = createSignal(false)
  const timer = setTimeout(() => setShown(true), props.delay ?? 300)
  onCleanup(() => clearTimeout(timer))
  return (
    <Show when={shown()}>
      <span class="spinner" role="status" aria-label={t('common.loading')} />
    </Show>
  )
}

/** Blue count pill; hidden at zero. */
export function Badge(props: { n: number }) {
  return (
    <Show when={props.n > 0}>
      <span class="badge">{props.n > 99 ? '99+' : props.n}</span>
    </Show>
  )
}

/** 8px rounded bar; `value` is a percentage (0–100). Width changes are not animated. */
export function ProgressBar(props: { value: number; tone?: 'blue' | 'teal' | 'green'; label?: string }) {
  const pct = () => Math.min(100, Math.max(0, props.value || 0))
  return (
    <div class="pb" role="progressbar" aria-label={props.label} aria-valuemin="0" aria-valuemax="100" aria-valuenow={Math.round(pct())}>
      <i class={props.tone ?? 'blue'} style={{ width: `${pct()}%` }} />
    </div>
  )
}

/**
 * Light-blue notice strip with an info icon; closable when `onClose` is given. `role="alert"` for a failure that appears in
 * answer to something the user did: screen readers read it out at once.
 */
export function InfoBar(props: ParentProps<{ onClose?: () => void; role?: 'alert' | 'status'; actions?: JSX.Element }>) {
  return (
    <div class="infobar" role={props.role}>
      <Icon name="info" />
      <div class="infobar-body">{props.children}</div>
      {props.actions}
      <Show when={props.onClose}>
        <IconButton icon="close" label={t('common.close')} variant="ghost" onClick={() => props.onClose?.()} />
      </Show>
    </div>
  )
}

/** A small round status mark: on (green) / off (grey), or a `tone` (warn amber, danger red). Decorative: say it in text too. */
export function StatusDot(props: { on: boolean; hollow?: boolean; tone?: 'ok' | 'warn' | 'danger' | 'off' }) {
  return (
    <span
      class="dot"
      classList={{ off: props.tone ? props.tone === 'off' : !props.on, hollow: !!props.hollow, warn: props.tone === 'warn', danger: props.tone === 'danger' }}
      aria-hidden="true"
    />
  )
}

/**
 * A status-bar count as openlist-web writes it ("共 **33** 个种子"): the string of `k` with `{n}` and `{total}` in bold
 * (grouped by locale) and any other value kept on one line.
 */
export function Counted(props: { k: DictKey; values: Record<string, string | number> }) {
  const shown = (v: string | number) => (typeof v === 'number' ? v.toLocaleString(locale()) : v)
  return (
    <span class="counted">
      <For each={template(props.k, props.values).split(/(\{\w+\})/)}>
        {(part) => {
          const name = /^\{(\w+)\}$/.exec(part)?.[1]
          if (name === undefined) return part
          const v = () => (name in props.values ? shown(props.values[name]!) : part)
          return name === 'n' || name === 'total' ? <b>{v()}</b> : <span class="nobr">{v()}</span>
        }}
      </For>
    </span>
  )
}

/** A whole view that could not load: warning art, what failed, why, and a Retry. */
export function LoadError(props: { title: string; message: string; onRetry: () => void; retryLabel?: string; class?: string }) {
  return (
    <div class={['empty load-error', props.class ?? ''].filter(Boolean).join(' ')} role="alert">
      <span class="empty-art">
        <Icon name="warning" size={40} />
      </span>
      <div class="empty-title">{props.title}</div>
      <div class="empty-error">{props.message}</div>
      <div class="empty-acts">
        <Button variant="primary" icon="refresh" onClick={() => props.onRetry()}>
          {props.retryLabel ?? t('common.retry')}
        </Button>
      </div>
    </div>
  )
}
