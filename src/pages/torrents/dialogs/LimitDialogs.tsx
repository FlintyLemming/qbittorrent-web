import { createSignal, createUniqueId, onMount, Show } from 'solid-js'
import type { Preferences } from '~/api/types'
import { t } from '~/i18n'
import { errorText } from '~/lib/errors'
import { formatLimit } from '~/lib/format'
import { loadQbPrefs, saveQbPrefs } from '~/state/qbprefs'
import { sync } from '~/state/sync'
import { Button } from '~/ui/Button'
import { createSubmit, Dialog, DialogFoot, openModal } from '~/ui/Dialog'
import { LoadError, Spinner } from '~/ui/Feedback'
import { Icon } from '~/ui/Icon'
import { kibText, parseKiBField } from './limits'
import { LimitInput, Subject } from './parts'

export type Direction = 'dl' | 'ul'

const isCoarsePointer = () => globalThis.matchMedia?.('(pointer: coarse)').matches ?? false

/**
 * A speed limit of torrents (torrents/setDownloadLimit, setUploadLimit), in KiB/s; empty is none. Opens with what the
 * live list knows and takes the server's own values when they arrive (unless something was typed). A selection with
 * different limits shows an empty field marked as such; OK without a change leaves the limits as they are.
 */
export function torrentLimitDialog(o: {
  dir: Direction
  names: readonly string[]
  /** The limit the torrents share (bytes/s, 0 = none); undefined when they differ. */
  initial: number | undefined
  /** The server's current value for the selection (undefined when they differ). */
  load: () => Promise<number | undefined>
  /** The global limit now in force, bytes/s. */
  global: number
  submit: (bytes: number) => Promise<void>
}): Promise<boolean> {
  return openModal<boolean>((done) => {
    const id = createUniqueId()
    const [value, setValue] = createSignal(kibText(o.initial))
    const [mixed, setMixed] = createSignal(o.initial === undefined)
    const [touched, setTouched] = createSignal(false)
    const [bad, setBad] = createSignal(false)
    onMount(() => {
      o.load().then(
        (v) => {
          if (touched()) return
          setMixed(v === undefined)
          setValue(kibText(v))
        },
        () => {}, // the live list's value stays
      )
    })
    const { busy, error, setError, submit } = createSubmit(
      async () => {
        // Nothing typed: each keeps its own (a limit that is not whole KiB/s, shown rounded, is not rewritten either).
        if (!touched()) return
        const bytes = parseKiBField(value())
        if (bytes === null) {
          setBad(true)
          setError(t('actions.bad_limit'))
          return false
        }
        await o.submit(bytes)
      },
      () => done(true),
    )
    const input = (v: string) => {
      setValue(v)
      setTouched(true)
      setBad(false)
      setError('')
    }
    return (
      <Dialog
        open
        title={o.dir === 'dl' ? t('actions.dl_limit_title') : t('actions.ul_limit_title')}
        width={440}
        onClose={() => done(false)}
        onConfirm={() => void submit()}
        footer={<DialogFoot error={error()} busy={busy()} onCancel={() => done(false)} onOk={() => void submit()} />}
      >
        <Subject names={o.names} />
        <div class="ta-field">
          <label for={id}>{o.dir === 'dl' ? t('actions.dl_limit') : t('actions.ul_limit')}</label>
          <div class="ta-inline">
            <LimitInput id={id} value={value()} invalid={bad()} onInput={input} />
            <Button onClick={() => input('')}>{t('common.unlimited')}</Button>
          </div>
        </div>
        <Show when={mixed() && !touched()}>
          <p class="ta-note">{t('actions.limit_mixed')}</p>
        </Show>
        <p class="ta-note">{t('actions.limit_global', { limit: formatLimit(o.global) })}</p>
      </Dialog>
    )
  })
}

const KEYS: Record<Direction, { normal: string; alt: string }> = {
  dl: { normal: 'dl_limit', alt: 'alt_dl_limit' },
  ul: { normal: 'up_limit', alt: 'alt_up_limit' },
}

const num = (p: Preferences, key: string): number => (typeof p[key] === 'number' ? (p[key] as number) : 0)

/**
 * The global download or upload limit, normal and alternative ("turtle"), saved as preferences (bytes/s; 0 = none).
 * Says which of the two is in force now. Resolves to whether anything was saved.
 */
export function globalLimitDialog(dir: Direction): Promise<boolean> {
  return openModal<boolean>((done) => {
    const ids = { normal: createUniqueId(), alt: createUniqueId() }
    const keys = KEYS[dir]
    const [loaded, setLoaded] = createSignal<Preferences | null>(null)
    const [loadError, setLoadError] = createSignal('')
    const [normal, setNormal] = createSignal('')
    const [alt, setAlt] = createSignal('')
    const [bad, setBad] = createSignal<'normal' | 'alt' | null>(null)
    const altOn = () => sync.server.use_alt_speed_limits
    /** What the fields showed when loaded: a limit that is not whole KiB/s shows rounded, and is saved only if edited. */
    const shown = { normal: '', alt: '' }

    const load = () => {
      setLoadError('')
      setLoaded(null)
      // Fresh from the server: the limits may have changed elsewhere since sign-in.
      loadQbPrefs(true).then(
        (p) => {
          shown.normal = kibText(num(p, keys.normal))
          shown.alt = kibText(num(p, keys.alt))
          setNormal(shown.normal)
          setAlt(shown.alt)
          setLoaded(p)
          // The fields have just appeared: put the cursor in the first, as the dialog does for fields there from the start.
          if (!isCoarsePointer()) document.getElementById(ids.normal)?.focus()
        },
        (e: unknown) => setLoadError(errorText(e)),
      )
    }
    onMount(load)

    const { busy, error, setError, submit } = createSubmit(
      async () => {
        const p = loaded()
        if (!p) return false
        const n = parseKiBField(normal())
        const a = parseKiBField(alt())
        if (n === null || a === null) {
          setBad(n === null ? 'normal' : 'alt')
          setError(t('actions.bad_limit'))
          return false
        }
        const changed: Preferences = {}
        if (n !== parseKiBField(shown.normal)) changed[keys.normal] = n
        if (a !== parseKiBField(shown.alt)) changed[keys.alt] = a
        await saveQbPrefs(changed)
      },
      () => done(true),
    )
    const edit = (set: (v: string) => void) => (v: string) => {
      set(v)
      setBad(null)
      setError('')
    }
    return (
      <Dialog
        open
        title={dir === 'dl' ? t('actions.global_dl_title') : t('actions.global_ul_title')}
        width={440}
        onClose={() => done(false)}
        onConfirm={() => void submit()}
        footer={
          // Nothing to save until the limits are in (the dialog itself takes the first focus meanwhile, so Esc works).
          <DialogFoot error={error()} busy={busy()} okDisabled={!loaded()} onCancel={() => done(false)} onOk={() => void submit()} />
        }
      >
        <Show
          when={loaded()}
          fallback={
            <Show
              when={loadError()}
              fallback={
                <div class="ta-loading">
                  <Spinner />
                </div>
              }
            >
              <LoadError title={t('actions.limits_load_failed')} message={loadError()} onRetry={load} />
            </Show>
          }
        >
          <div class="ta-form">
            <label class="ta-k" for={ids.normal}>
              {t('actions.limit_normal')}
            </label>
            <div class="ta-v">
              <LimitInput id={ids.normal} value={normal()} invalid={bad() === 'normal'} onInput={edit(setNormal)} />
              <Show when={!altOn()}>
                <span class="ta-inforce">{t('actions.in_force')}</span>
              </Show>
            </div>
            <label class="ta-k" for={ids.alt}>
              <span class="ta-k-ico">
                <Icon name="turtle" size={14} />
                {t('actions.limit_alt')}
              </span>
            </label>
            <div class="ta-v">
              <LimitInput id={ids.alt} value={alt()} invalid={bad() === 'alt'} onInput={edit(setAlt)} />
              <Show when={altOn()}>
                <span class="ta-inforce">{t('actions.in_force')}</span>
              </Show>
            </div>
          </div>
          <p class="ta-note">{altOn() ? t('actions.alt_on_note') : t('actions.alt_off_note')}</p>
          <Show when={loaded()?.scheduler_enabled === true}>
            <p class="ta-note">{t('actions.scheduler_note')}</p>
          </Show>
        </Show>
      </Dialog>
    )
  })
}
