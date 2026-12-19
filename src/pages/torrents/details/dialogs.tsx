import { createSignal, createUniqueId, onMount, Show } from 'solid-js'
import { t } from '~/i18n'
import { createSubmit, Dialog, DialogFoot, openModal } from '~/ui/Dialog'
import { parseTier } from './trackers'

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

export interface TrackerEditOptions {
  url: string
  /** The current tier; null when the server cannot change it (Web API before 2.13), and the field is left out. */
  tier: number | null
  /** Why the URL cannot be used, or null. */
  validateUrl: (url: string) => string | null
  /** Does the change; a failure keeps the dialog open with the server's reason. */
  submit: (next: { url: string; tier?: number }) => Promise<void>
}

/**
 * 编辑跟踪器: its URL and (Web API 2.13+) its tier, as qBittorrent's own tracker editing dialog. Like inputDialog, the
 * request runs inside the dialog and a refusal stays in it.
 */
export function trackerEditDialog(o: TrackerEditOptions): Promise<boolean> {
  return openModal<boolean>((done) => {
    const urlId = createUniqueId()
    const tierId = createUniqueId()
    const [url, setUrl] = createSignal(o.url)
    const [tier, setTier] = createSignal(o.tier === null ? '' : String(o.tier))
    const [problem, setProblem] = createSignal<{ field: 'url' | 'tier'; msg: string } | null>(null)
    const send = createSubmit(
      () => o.submit({ url: url().trim(), tier: o.tier === null ? undefined : (parseTier(tier()) ?? undefined) }),
      () => done(true),
    )
    let urlField!: HTMLInputElement
    let tierField: HTMLInputElement | undefined

    onMount(() => {
      if (coarse()) return
      urlField.focus()
      urlField.select()
    })

    const close = () => {
      if (!send.busy()) done(false)
    }
    const submit = () => {
      if (send.busy() || !url().trim()) return
      const bad = o.validateUrl(url())
      if (bad) {
        setProblem({ field: 'url', msg: bad })
        urlField.focus()
        return
      }
      if (o.tier !== null && parseTier(tier()) === null) {
        setProblem({ field: 'tier', msg: t('details.tr.bad_tier') })
        tierField?.focus()
        return
      }
      void send.submit()
    }
    const edited = () => {
      setProblem(null)
      send.setError('')
    }
    const shown = () => problem()?.msg ?? (send.error() || null)

    return (
      <Dialog
        open
        title={t('details.tr.edit_title')}
        width={480}
        onClose={close}
        onConfirm={submit}
        footer={<DialogFoot busy={send.busy()} okDisabled={!url().trim()} onCancel={close} onOk={submit} />}
      >
        <div class="td-form">
          <label class="dlg-label" for={urlId}>
            <span>{t('details.tr.edit_label')}</span>
          </label>
          <input
            ref={(el) => (urlField = el)}
            id={urlId}
            type="text"
            class="input td-in mono"
            value={url()}
            readOnly={send.busy()}
            spellcheck={false}
            autocomplete="off"
            aria-invalid={problem()?.field === 'url' ? 'true' : undefined}
            onInput={(e) => {
              setUrl(e.currentTarget.value)
              edited()
            }}
          />
          <Show when={o.tier !== null}>
            <label class="dlg-label" for={tierId}>
              <span>{t('details.tr.tier')}</span>
            </label>
            <input
              ref={(el) => (tierField = el)}
              id={tierId}
              type="number"
              inputmode="numeric"
              min="0"
              max="255"
              step="1"
              class="input td-tier"
              value={tier()}
              readOnly={send.busy()}
              aria-invalid={problem()?.field === 'tier' ? 'true' : undefined}
              onInput={(e) => {
                setTier(e.currentTarget.value)
                edited()
              }}
            />
          </Show>
        </div>
        <Show when={shown()}>
          <div class="dlg-error" role="alert">
            {shown()}
          </div>
        </Show>
      </Dialog>
    )
  })
}
