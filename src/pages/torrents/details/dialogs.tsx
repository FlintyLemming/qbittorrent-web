import { createSignal, createUniqueId, onMount, Show } from 'solid-js'
import { createSubmit, Dialog, DialogFoot, openModal } from '~/ui/Dialog'

export interface InputDialogOptions {
  title: string
  label: string
  initial?: string
  placeholder?: string
  okText?: string
  /** Several lines (a list of URLs or peers); Ctrl/⌘+Enter confirms. */
  multiline?: boolean
  /** A hint under the field. */
  hint?: string
  mono?: boolean
  /** Why the text cannot be used, or null. Checked on confirm. */
  validate?: (text: string) => string | null
  /** Does the change; a failure keeps the dialog open with the server's reason. */
  submit: (text: string) => Promise<void>
}

const coarse = () => globalThis.matchMedia?.('(pointer: coarse)').matches ?? false

/**
 * A dialog for URLs or addresses (one, or a list of lines) that sends them itself, like promptDialog with `submit`
 * (which has no list field, placeholder or monospace): OK reads 处理中… while the request runs (createSubmit +
 * DialogFoot), and a failure (the server's 409 message, an unreachable server) stays in the dialog under the field
 * instead of closing it. Resolves true once the request succeeded.
 */
export function inputDialog(o: InputDialogOptions): Promise<boolean> {
  return openModal<boolean>((done) => {
    const id = createUniqueId()
    const [value, setValue] = createSignal(o.initial ?? '')
    const [problem, setProblem] = createSignal<string | null>(null)
    const send = createSubmit(() => o.submit(value()), () => done(true))
    let field!: HTMLInputElement | HTMLTextAreaElement

    onMount(() => {
      if (coarse()) return // the keyboard would cover half the dialog before anything is asked
      field.focus()
      field.select()
    })

    // Not while the request runs: closing would not stop it, and its outcome would go unseen.
    const close = () => {
      if (!send.busy()) done(false)
    }
    const submit = () => {
      const text = value()
      // Enter in the field (or Ctrl/⌘+Enter) confirms even while OK is disabled for an empty field.
      if (send.busy() || !text.trim()) return
      const p = o.validate?.(text) ?? null
      if (p) {
        setProblem(p)
        field.focus()
        return
      }
      void send.submit()
    }
    const onInput = (v: string) => {
      setValue(v)
      setProblem(null)
      send.setError('')
    }
    const shown = () => problem() ?? (send.error() || null)

    return (
      <Dialog
        open
        title={o.title}
        width={o.multiline ? 520 : 440}
        onClose={close}
        onConfirm={submit}
        footer={<DialogFoot busy={send.busy()} okText={o.okText} okDisabled={!value().trim()} onCancel={close} onOk={submit} />}
      >
        <label class="dlg-label" for={id}>
          <span>{o.label}</span>
        </label>
        {/* Read-only, not disabled, while the request runs: a disabled field would drop the focus out of the dialog. */}
        <Show
          when={o.multiline}
          fallback={
            <input
              ref={(el) => (field = el)}
              id={id}
              type="text"
              class="input td-in"
              classList={{ mono: !!o.mono }}
              value={value()}
              placeholder={o.placeholder}
              readOnly={send.busy()}
              spellcheck={false}
              autocomplete="off"
              aria-invalid={shown() ? 'true' : undefined}
              onInput={(e) => onInput(e.currentTarget.value)}
            />
          }
        >
          <textarea
            ref={(el) => (field = el)}
            id={id}
            class="input td-ta"
            classList={{ mono: !!o.mono }}
            value={value()}
            placeholder={o.placeholder}
            readOnly={send.busy()}
            spellcheck={false}
            rows={6}
            aria-invalid={shown() ? 'true' : undefined}
            onInput={(e) => onInput(e.currentTarget.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && (e.ctrlKey || e.metaKey) && !e.isComposing) {
                e.preventDefault()
                submit()
              }
            }}
          />
        </Show>
        <Show when={o.hint}>
          <p class="td-hint">{o.hint}</p>
        </Show>
        <Show when={shown()}>
          <div class="dlg-error" role="alert">
            {shown()}
          </div>
        </Show>
      </Dialog>
    )
  })
}
