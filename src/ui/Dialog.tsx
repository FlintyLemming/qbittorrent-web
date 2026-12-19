import { createSignal, createUniqueId, onCleanup, onMount, Show, type JSX } from 'solid-js'
import { Portal, render } from 'solid-js/web'
import { t } from '~/i18n'
import { errorText } from '~/lib/errors'
import { Button, IconButton } from './Button'
import { TextInput } from './Field'
import { cycleTab, returnFocus } from './focus'
import { fenceTaps } from './tapfence'

type DialogProps = {
  open: boolean
  title: string
  width?: number
  onClose: () => void
  onConfirm?: () => void
  /** Replaces the default Cancel / OK footer. */
  footer?: JSX.Element
  okText?: string
  okDisabled?: boolean
  danger?: boolean
  children?: JSX.Element
}

const isCoarsePointer = () => globalThis.matchMedia?.('(pointer: coarse)').matches ?? false

function DialogBody(props: DialogProps) {
  const titleId = createUniqueId()
  const opener = document.activeElement as HTMLElement | null
  let box!: HTMLDivElement

  onMount(() => {
    fenceTaps() // a double tap's second tap would land on the dialog that came up
    // Back / Forward (a phone's back gesture above all) dismisses it, as it does menus: what it asks about belongs to
    // the page being left. Added once the dialog is up, so the Back that opened it (the unsaved-edits question asked
    // while leaving the viewer) is not seen: listeners added during a dispatch miss that event.
    const dismiss = () => props.onClose()
    window.addEventListener('popstate', dismiss)
    onCleanup(() => window.removeEventListener('popstate', dismiss))
    if (box.contains(document.activeElement)) return
    const target = isCoarsePointer()
      ? box
      : // The first field that can take input: not a disabled one, and of a radio group only the chosen option.
        (box.querySelector<HTMLElement>(
          '.dlg-body input:not(:disabled):not([type=radio]):not([type=hidden]), .dlg-body input[type=radio]:checked:not(:disabled), .dlg-body textarea:not(:disabled), .dlg-body select:not(:disabled)',
        ) ??
          box.querySelector<HTMLElement>('.dlg-foot .btn.primary:not(:disabled), .dlg-foot .btn.danger:not(:disabled)') ??
          box)
    target.focus()
  })
  onCleanup(() => {
    fenceTaps() // ... or, as it closes, on the page under 确定 or ×
    returnFocus(opener)
  })

  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === 'Escape') {
      e.stopPropagation()
      props.onClose()
    } else if (e.key === 'Enter' && props.onConfirm && !e.isComposing) {
      const tag = (e.target as HTMLElement).tagName
      if (tag === 'TEXTAREA' || tag === 'BUTTON' || tag === 'SELECT') return
      e.preventDefault()
      props.onConfirm()
    } else if (e.key === 'Tab') cycleTab(e, box)
  }

  return (
    <Portal>
      <div
        class="scrim"
        // Clicking the scrim is inert; keep it from stealing focus so Esc/Enter/Tab handling stays alive.
        onMouseDown={(e) => e.target === e.currentTarget && e.preventDefault()}
      >
        <div
          ref={box}
          class="dlg"
          role="dialog"
          aria-modal="true"
          aria-labelledby={titleId}
          tabindex="-1"
          style={{ width: `${props.width ?? 420}px` }}
          onKeyDown={onKeyDown}
        >
          <div class="dlg-head">
            <span id={titleId}>{props.title}</span>
            <IconButton icon="close" label={t('common.close')} variant="ghost" onClick={() => props.onClose()} />
          </div>
          <div class="dlg-body">{props.children}</div>
          <Show when={props.footer ?? props.onConfirm}>
            <div class="dlg-foot">
              {props.footer ?? (
                <>
                  <Button onClick={() => props.onClose()}>{t('common.cancel')}</Button>
                  <Button variant={props.danger ? 'danger' : 'primary'} disabled={props.okDisabled} onClick={() => props.onConfirm?.()}>
                    {props.okText ?? t('common.ok')}
                  </Button>
                </>
              )}
            </div>
          </Show>
        </div>
      </div>
    </Portal>
  )
}

/** Modal dialog: focus moves in on open, cycles with Tab, and returns to the opener on close. */
export function Dialog(props: DialogProps) {
  return (
    <Show when={props.open}>
      <DialogBody {...props} />
    </Show>
  )
}

/** Mounts `view` in its own root; `done(value)` resolves the promise and tears it down. */
export function openModal<T>(view: (done: (v: T) => void) => JSX.Element): Promise<T> {
  return new Promise<T>((resolve) => {
    const host = document.createElement('div')
    document.body.append(host)
    const dispose = render(() => view((v) => {
      resolve(v)
      queueMicrotask(() => {
        dispose()
        host.remove()
      })
    }), host)
  })
}

export function confirmDialog(o: { title: string; message: string; okText?: string; danger?: boolean }): Promise<boolean> {
  return openModal<boolean>((done) => (
    <Dialog open title={o.title} okText={o.okText} danger={o.danger} onClose={() => done(false)} onConfirm={() => done(true)}>
      <p class="dlg-msg">{o.message}</p>
    </Dialog>
  ))
}

/**
 * The busy and error state of a dialog whose OK sends a request: it stays open while the request runs and shows the
 * server's answer when it fails, so nothing typed is lost. `run` returns false when it found a problem itself (and
 * showed it); anything else closes the dialog through `onDone`.
 */
export function createSubmit(run: () => Promise<void | false>, onDone: () => void) {
  const [busy, setBusy] = createSignal(false)
  const [error, setError] = createSignal('')
  const submit = async () => {
    if (busy()) return
    setBusy(true)
    setError('')
    try {
      if ((await run()) !== false) onDone()
    } catch (e) {
      setError(errorText(e))
    } finally {
      setBusy(false)
    }
  }
  return { busy, error, setError, submit }
}

/**
 * A dialog footer for createSubmit: the error on the left, then Cancel and OK. OK stays enabled while busy (a
 * disabled button would drop the focus out of the dialog, and Esc with it); createSubmit ignores a second press.
 */
export function DialogFoot(props: {
  error?: string
  busy?: boolean
  okText?: string
  okDisabled?: boolean
  danger?: boolean
  onCancel: () => void
  onOk: () => void
  /** Left of the message (a "New category" button). */
  start?: JSX.Element
}) {
  return (
    <>
      {props.start}
      <span class="dlg-foot-msg" title={props.error || undefined}>
        <Show when={props.error}>
          <span role="alert">{props.error}</span>
        </Show>
      </span>
      <Button onClick={() => props.onCancel()}>{t('common.cancel')}</Button>
      <Button
        variant={props.danger ? 'danger' : 'primary'}
        disabled={props.okDisabled}
        aria-busy={props.busy ? 'true' : undefined}
        onClick={() => props.onOk()}
      >
        {props.busy ? t('common.working') : (props.okText ?? t('common.ok'))}
      </Button>
    </>
  )
}

/**
 * One line of text. With `submit`, OK runs it while the dialog stays open (busy), and a failure is shown in the dialog
 * instead of closing it: use that whenever the answer is sent to the server.
 */
export function promptDialog(o: {
  title: string
  label?: string
  initial?: string
  okText?: string
  /** Pre-select only the part before the last dot (file extension stays untouched). */
  selectBase?: boolean
  validate?: (v: string) => string | null
  submit?: (v: string) => Promise<void>
}): Promise<string | null> {
  return openModal<string | null>((done) => {
    const [value, setValue] = createSignal(o.initial ?? '')
    const [error, setError] = createSignal<string | null>(null)
    const send = createSubmit(async () => {
      await o.submit!(value())
    }, () => done(value()))
    const submit = () => {
      const err = o.validate?.(value()) ?? null
      if (err) return setError(err)
      if (o.submit) void send.submit()
      else done(value())
    }
    const shown = () => error() ?? (send.error() || null)
    return (
      <Dialog
        open
        title={o.title}
        // While the request runs, closing would leave its answer with nowhere to go.
        onClose={() => !send.busy() && done(null)}
        onConfirm={submit}
        footer={
          o.submit ? (
            <DialogFoot busy={send.busy()} okText={o.okText} onCancel={() => !send.busy() && done(null)} onOk={submit} />
          ) : undefined
        }
        okText={o.okText}
      >
        <label class="dlg-label">
          <Show when={o.label}>
            <span>{o.label}</span>
          </Show>
          <TextInput
            value={value()}
            onInput={(v) => {
              setValue(v)
              setError(null)
              send.setError('')
            }}
            aria-invalid={shown() ? 'true' : undefined}
            ref={(el) => {
              onMount(() => {
                if (isCoarsePointer()) return
                el.focus()
                const dot = (o.initial ?? '').lastIndexOf('.')
                if (o.selectBase && dot > 0) el.setSelectionRange(0, dot)
                else el.select()
              })
            }}
          />
        </label>
        <Show when={shown()}>
          <div class="dlg-error" role="alert">{shown()}</div>
        </Show>
      </Dialog>
    )
  })
}
