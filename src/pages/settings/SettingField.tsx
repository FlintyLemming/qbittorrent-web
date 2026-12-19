import { createMemo, createSignal, createUniqueId, Match, Show, Switch, type JSX } from 'solid-js'
import { Button, IconButton } from '~/ui/Button'
import { Select, Switch as Toggle, TextInput } from '~/ui/Field'
import { PathInput } from '~/ui/PathInput'
import { fieldById } from './groups'
import { randomPort, type Edit, type FieldDef } from './model'
import type { SettingsState } from './state'
import { fieldErrorText, fieldHelp, fieldLabel, st } from './strings'

const pad2 = (n: number) => String(n).padStart(2, '0')
const HOURS = Array.from({ length: 24 }, (_, i) => ({ value: pad2(i), label: pad2(i) }))
const MINUTES = Array.from({ length: 60 }, (_, i) => ({ value: pad2(i), label: pad2(i) }))
const EMPTY: Edit = { on: false, text: '' }

/** Keyboard for a number box: phones' numeric pads lack the minus sign that -1 ("unlimited") needs. */
function inputMode(def: FieldDef): 'numeric' | 'decimal' | undefined {
  if (def.min !== undefined && def.min < 0) return undefined
  return def.float || (def.factor ?? 1) !== 1 ? 'decimal' : 'numeric'
}

/** One setting: its control by kind, label, help line and validation message. */
export function SettingField(props: { def: FieldDef; state: SettingsState; indent?: boolean }) {
  const uid = createUniqueId()
  const inputId = `st-${uid}`
  const labelId = `${inputId}-l`
  const helpId = `${inputId}-h`
  const errId = `${inputId}-e`
  const [showPw, setShowPw] = createSignal(false)

  const edit = () => props.state.edit(props.def.id) ?? EMPTY
  const off = () => !props.state.enabled(props.def)
  const error = () => props.state.errors().get(props.def.id)
  const label = () => fieldLabel(props.def)
  const help = () => fieldHelp(props.def)
  const describedBy = () => [help() ? helpId : '', error() ? errId : ''].filter(Boolean).join(' ') || undefined
  const invalid = (): 'true' | undefined => (error() ? 'true' : undefined)
  const setText = (text: string) => props.state.set(props.def.id, { text })
  const setOn = (on: boolean) => props.state.set(props.def.id, { on })
  const companion = createMemo(() => {
    const c = props.def.companion ? fieldById(props.def.companion) : undefined
    return c && props.state.present(c) ? c : undefined
  })

  const unit = (): JSX.Element => (
    <Show when={props.def.unit}>{(u) => <span class="st-unit">{st(`unit.${u()}`)}</span>}</Show>
  )

  /**
   * The switch of a switch, limit or optional path: the field's help and error describe it. Invalid only as a field of
   * its own: a limit's or an optional path's error is about the box beside it.
   */
  const toggle = () => (
    <Toggle
      checked={edit().on}
      disabled={off()}
      label={label()}
      aria-invalid={props.def.kind === 'switch' ? invalid() : undefined}
      aria-describedby={describedBy()}
      onChange={setOn}
    />
  )

  // Accessors, not values: the box must stay the same element (and keep focus) as it is enabled and disabled.
  const numberBox = (disabled: () => boolean, labelled = false) => (
    <TextInput
      id={labelled ? undefined : inputId}
      class="st-num"
      inputmode={inputMode(props.def)}
      autocomplete="off"
      value={edit().text}
      disabled={disabled()}
      aria-label={labelled ? label() : undefined}
      aria-invalid={invalid()}
      aria-describedby={describedBy()}
      onInput={setText}
    />
  )

  const labelRow = (forInput = true) => (
    <div class="mg-set-lbl-row">
      <Show when={forInput} fallback={<span class="mg-field-lbl" id={labelId}>{label()}</span>}>
        <label class="mg-field-lbl" for={inputId}>
          {label()}
        </label>
      </Show>
      <Show when={props.def.restart}>
        <span class="mg-set-ro">{st('restart')}</span>
      </Show>
    </div>
  )

  return (
    <div
      class="mg-field st-field"
      classList={{ 'st-dep': !!props.indent, 'st-off': off(), 'st-sw': ['switch', 'limit', 'optpath'].includes(props.def.kind) }}
      data-field={props.def.id}
    >
      <Switch>
        <Match when={props.def.kind === 'switch'}>
          {toggle()}
        </Match>

        <Match when={props.def.kind === 'limit'}>
          <div class="st-row st-lim">
            {toggle()}
            {numberBox(() => off() || !edit().on, true)}
            {unit()}
          </div>
        </Match>

        <Match when={props.def.kind === 'number'}>
          {labelRow()}
          <div class="st-row">
            {numberBox(off)}
            {unit()}
            <Show when={companion()}>
              {(c) => (
                <span class="st-sel st-sel-sm">
                  <Select
                    aria-label={fieldLabel(c())}
                    value={props.state.edit(c().id)?.text ?? ''}
                    options={props.state.options(c())}
                    disabled={!props.state.enabled(c())}
                    onChange={(v) => props.state.set(c().id, { text: v })}
                  />
                </span>
              )}
            </Show>
            <Show when={props.def.action === 'random-port'}>
              <Button disabled={off()} onClick={() => setText(String(randomPort()))}>
                {st('random')}
              </Button>
            </Show>
          </div>
        </Match>

        <Match when={props.def.kind === 'select'}>
          {labelRow()}
          <span class="st-sel">
            <Select
              id={inputId}
              value={edit().text}
              options={props.state.options(props.def)}
              disabled={off()}
              aria-invalid={invalid()}
              aria-describedby={describedBy()}
              onChange={setText}
            />
          </span>
        </Match>

        <Match when={props.def.kind === 'time'}>
          {labelRow(false)}
          <div class="st-row st-time" role="group" aria-labelledby={labelId} aria-describedby={describedBy()}>
            <span class="st-sel st-sel-xs">
              <Select
                aria-label={st('hour')}
                aria-invalid={invalid()}
                value={edit().text.split(':')[0] ?? ''}
                options={HOURS}
                disabled={off()}
                onChange={(h) => setText(`${h}:${edit().text.split(':')[1] ?? '00'}`)}
              />
            </span>
            <span class="st-colon" aria-hidden="true">
              :
            </span>
            <span class="st-sel st-sel-xs">
              <Select
                aria-label={st('minute')}
                aria-invalid={invalid()}
                value={edit().text.split(':')[1] ?? ''}
                options={MINUTES}
                disabled={off()}
                onChange={(m) => setText(`${edit().text.split(':')[0] ?? '00'}:${m}`)}
              />
            </span>
          </div>
        </Match>

        <Match when={props.def.kind === 'path'}>
          {labelRow()}
          <PathInput
            id={inputId}
            value={edit().text}
            mode={props.def.pathMode}
            disabled={off()}
            invalid={!!error()}
            aria-describedby={describedBy()}
            onInput={setText}
          />
        </Match>

        <Match when={props.def.kind === 'optpath'}>
          {toggle()}
          <div class="st-sub">
            <PathInput
              value={edit().text}
              mode={props.def.pathMode}
              disabled={off() || !edit().on}
              aria-label={label()}
              invalid={!!error()}
              aria-describedby={describedBy()}
              onInput={setText}
            />
          </div>
        </Match>

        <Match when={props.def.kind === 'password'}>
          {/* new-password: browsers ignore "off" on password boxes and would fill in the saved WebUI sign-in. */}
          {labelRow()}
          <div class="st-row st-pw">
            <TextInput
              id={inputId}
              type={showPw() ? 'text' : 'password'}
              autocomplete="new-password"
              placeholder={props.def.placeholder ? st(props.def.placeholder) : props.state.writeOnly(props.def) ? st('pw_keep') : undefined}
              value={edit().text}
              disabled={off()}
              aria-invalid={invalid()}
              aria-describedby={describedBy()}
              onInput={setText}
            />
            <IconButton
              icon={showPw() ? 'eye-off' : 'eye'}
              label={showPw() ? st('hide_pw') : st('show_pw')}
              aria-pressed={showPw()}
              disabled={off()}
              onClick={() => setShowPw((v) => !v)}
            />
          </div>
        </Match>

        <Match when={props.def.kind === 'textarea'}>
          {labelRow()}
          <textarea
            id={inputId}
            class="mg-textarea st-ta"
            rows={props.def.rows ?? 4}
            spellcheck={false}
            value={edit().text}
            disabled={off()}
            aria-invalid={invalid()}
            aria-describedby={describedBy()}
            onInput={(e) => setText(e.currentTarget.value)}
          />
        </Match>

        <Match when={props.def.kind === 'readonly'}>
          <div class="mg-set-lbl-row">
            <label class="mg-field-lbl" for={inputId}>
              {label()}
            </label>
            <span class="mg-set-ro">{st('readonly')}</span>
          </div>
          <textarea
            id={inputId}
            class="mg-textarea st-ta st-ro"
            rows={props.def.rows ?? 4}
            readonly
            value={edit().text}
            aria-describedby={describedBy()}
          />
        </Match>

        <Match when={props.def.kind === 'text'}>
          {labelRow()}
          <TextInput
            id={inputId}
            mono={props.def.mono}
            autocomplete="off"
            spellcheck={false}
            value={edit().text}
            disabled={off()}
            aria-invalid={invalid()}
            aria-describedby={describedBy()}
            onInput={setText}
          />
        </Match>
      </Switch>

      <Show when={help()}>
        <div class="mg-field-help st-help" id={helpId}>
          {help()}
        </div>
      </Show>
      <Show when={error()}>
        {(e) => (
          <div class="mg-field-err st-err" id={errId}>
            {fieldErrorText(e())}
          </div>
        )}
      </Show>
    </div>
  )
}
