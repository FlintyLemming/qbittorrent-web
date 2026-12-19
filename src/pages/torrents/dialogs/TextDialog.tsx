import { createSignal, onMount, Show } from 'solid-js'
import { t } from '~/i18n'
import { createSubmit, Dialog, DialogFoot, openModal } from '~/ui/Dialog'
import { TextInput } from '~/ui/Field'

const isCoarsePointer = () => globalThis.matchMedia?.('(pointer: coarse)').matches ?? false

/**
 * One text field whose OK sends a request (rename, new tags): ~/ui/Dialog's promptDialog with `submit`, plus a hint
 * under the field, a placeholder, and the value trimmed (empty refused). It stays open when the server refuses, with its
 * answer in the footer. Resolves to the value sent, or null when cancelled.
 */
export function textDialog(o: {
  title: string
  label: string
  initial?: string
  placeholder?: string
  hint?: string
  okText?: string
  /** Leaves an extension out of the selection ("name.iso" selects "name"). */
  selectBase?: boolean
  /** A message when the value cannot be sent. */
  validate?: (v: string) => string | null
  submit: (v: string) => Promise<void>
}): Promise<string | null> {
  return openModal<string | null>((done) => {
    const [value, setValue] = createSignal(o.initial ?? '')
    const { busy, error, setError, submit } = createSubmit(
      async () => {
        const v = value().trim()
        const bad = o.validate?.(v) ?? (v ? null : t('actions.required'))
        if (bad) {
          setError(bad)
          return false
        }
        await o.submit(v)
      },
      () => done(value().trim()),
    )
    return (
      <Dialog
        open
        title={o.title}
        width={440}
        onClose={() => done(null)}
        onConfirm={() => void submit()}
        footer={<DialogFoot error={error()} busy={busy()} okText={o.okText} onCancel={() => done(null)} onOk={() => void submit()} />}
      >
        <label class="dlg-label">
          <span>{o.label}</span>
          <TextInput
            value={value()}
            placeholder={o.placeholder}
            autocomplete="off"
            aria-invalid={error() ? 'true' : undefined}
            onInput={(v) => {
              setValue(v)
              setError('')
            }}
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
        <Show when={o.hint}>
          <p class="ta-note">{o.hint}</p>
        </Show>
      </Dialog>
    )
  })
}
