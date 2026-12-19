import { createUniqueId, For, Show } from 'solid-js'
import { t } from '~/i18n'
import { Checkbox, Radio, TextInput } from '~/ui/Field'
import type { ShareError, ShareForm } from './limits'

/** Small pieces the torrent dialogs share (the busy/error footer is ~/ui/Dialog's createSubmit + DialogFoot). */

const SHOWN = 5

/** The first few names of a list, then "and N more". */
export function NameList(props: { names: readonly string[] }) {
  return (
    <ul class="ta-names">
      <For each={props.names.slice(0, SHOWN)}>{(n) => <li title={n}>{n}</li>}</For>
      <Show when={props.names.length > SHOWN}>
        <li class="ta-names-more">{t('actions.and_more', { n: props.names.length - SHOWN })}</li>
      </Show>
    </ul>
  )
}

/** Which torrents a dialog acts on: the name of one, or how many and the first few names. */
export function Subject(props: { names: readonly string[] }) {
  return (
    <Show
      when={props.names.length > 1}
      fallback={
        <p class="ta-subject" title={props.names[0]}>
          {props.names[0]}
        </p>
      }
    >
      <div class="ta-subject-many">
        <p class="ta-subject">{t('actions.n_torrents', { n: props.names.length })}</p>
        <NameList names={props.names} />
      </div>
    </Show>
  )
}

/** A number field with its unit after it ("KiB/s", "分钟"). */
export function UnitInput(props: {
  value: string
  onInput: (v: string) => void
  unit: string
  id?: string
  label?: string
  disabled?: boolean
  invalid?: boolean
  placeholder?: string
  decimal?: boolean
}) {
  return (
    <span class="ta-unit-field" classList={{ disabled: !!props.disabled }}>
      <TextInput
        id={props.id}
        inputmode={props.decimal ? 'decimal' : 'numeric'}
        autocomplete="off"
        value={props.value}
        onInput={(v) => props.onInput(v)}
        disabled={props.disabled}
        placeholder={props.placeholder}
        aria-label={props.label}
        aria-invalid={props.invalid ? 'true' : undefined}
      />
      <span class="ta-unit" aria-hidden="true">
        {props.unit}
      </span>
    </span>
  )
}

/** A speed limit field in KiB/s; empty (or 0) is no limit. */
export function LimitInput(props: { value: string; onInput: (v: string) => void; id?: string; label?: string; disabled?: boolean; invalid?: boolean }) {
  return (
    <UnitInput
      id={props.id}
      label={props.label}
      value={props.value}
      onInput={(v) => props.onInput(v)}
      unit={t('actions.kibs')}
      disabled={props.disabled}
      invalid={props.invalid}
      placeholder={t('common.unlimited')}
      decimal
    />
  )
}

/** Share limits: the global ones, none, or the ratio / seeding time / inactive seeding time ticked here. */
export function ShareLimitsFields(props: {
  form: ShareForm
  onChange: (patch: Partial<ShareForm>) => void
  /** Inactive seeding time (qBittorrent 4.6+). */
  inactive: boolean
  disabled?: boolean
  invalid?: ShareError | null
}) {
  const name = createUniqueId()
  const custom = () => props.form.mode === 'custom' && !props.disabled
  return (
    <div class="ta-share">
      <div class="ta-share-modes" role="radiogroup" aria-label={t('actions.share_limits')}>
        <Radio name={name} label={t('actions.share_global')} checked={props.form.mode === 'global'} disabled={props.disabled} onChange={() => props.onChange({ mode: 'global' })} />
        <Radio name={name} label={t('actions.share_none')} checked={props.form.mode === 'unlimited'} disabled={props.disabled} onChange={() => props.onChange({ mode: 'unlimited' })} />
        <Radio name={name} label={t('actions.share_custom')} checked={props.form.mode === 'custom'} disabled={props.disabled} onChange={() => props.onChange({ mode: 'custom' })} />
      </div>
      <div class="ta-share-rows">
        <ShareRow
          label={t('actions.share_ratio')}
          on={props.form.ratioOn}
          value={props.form.ratio}
          unit=""
          decimal
          enabled={custom()}
          invalid={props.invalid === 'ratio'}
          onToggle={(on) => props.onChange({ ratioOn: on })}
          onInput={(v) => props.onChange({ ratio: v })}
        />
        <ShareRow
          label={t('actions.share_seed_time')}
          on={props.form.seedOn}
          value={props.form.seed}
          unit={t('actions.minutes')}
          enabled={custom()}
          invalid={props.invalid === 'seed'}
          onToggle={(on) => props.onChange({ seedOn: on })}
          onInput={(v) => props.onChange({ seed: v })}
        />
        <Show when={props.inactive}>
          <ShareRow
            label={t('actions.share_inactive_time')}
            on={props.form.inactiveOn}
            value={props.form.inactive}
            unit={t('actions.minutes')}
            enabled={custom()}
            invalid={props.invalid === 'inactive'}
            onToggle={(on) => props.onChange({ inactiveOn: on })}
            onInput={(v) => props.onChange({ inactive: v })}
          />
        </Show>
      </div>
    </div>
  )
}

/** One share limit: a box that turns it on, and its value. */
function ShareRow(props: {
  label: string
  on: boolean
  value: string
  unit: string
  decimal?: boolean
  enabled: boolean
  invalid: boolean
  onToggle: (on: boolean) => void
  onInput: (v: string) => void
}) {
  return (
    <div class="ta-share-row">
      <Checkbox label={props.label} checked={props.on} disabled={!props.enabled} onChange={(v) => props.onToggle(v)} />
      <UnitInput
        value={props.value}
        onInput={(v) => props.onInput(v)}
        unit={props.unit}
        label={props.label}
        decimal={props.decimal}
        disabled={!props.enabled || !props.on}
        invalid={props.invalid}
      />
    </div>
  )
}

/** The message for a share-limit field that is not a number in range. */
export const shareErrorText = (e: ShareError): string =>
  e === 'ratio' ? t('actions.bad_ratio') : t('actions.bad_minutes')
