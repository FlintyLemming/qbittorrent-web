import { createMemo, createSignal, createUniqueId, For, Show } from 'solid-js'
import { sendTestEmail } from '~/api/app'
import { ApiError } from '~/api/http'
import { apiAtLeast } from '~/api/version'
import { reportError } from '~/lib/errors'
import { navigateGuarded } from '~/state/router'
import { Button } from '~/ui/Button'
import { InfoBar } from '~/ui/Feedback'
import { toast } from '~/ui/Toast'
import { COMPANIONS } from './groups'
import { condKeys, scanDirRows, type FieldDef, type Section } from './model'
import { SettingField } from './SettingField'
import type { SettingsState } from './state'
import { sectionNote, sectionTitle, st } from './strings'

/** The watched folders, read-only (the API's scan_dirs is deprecated; qBittorrent edits them itself). */
function ScanDirs(props: { value: unknown }) {
  const rows = () => scanDirRows(props.value)
  const target = (t: string) => (t === 'monitored' ? st('scan_monitored') : t === 'default' ? st('scan_default') : t)
  return (
    <Show when={rows().length > 0} fallback={<p class="mg-muted">{st('scan_empty')}</p>}>
      <ul class="mg-list st-scan">
        <For each={rows()}>
          {(r) => (
            <li class="mg-item">
              <div class="mg-item-main">
                <span class="mg-mono st-scan-path">{r.path}</span>
                <span class="mg-dim st-scan-to">→ {target(r.target)}</span>
              </div>
            </li>
          )}
        </For>
      </ul>
    </Show>
  )
}

/** 发送测试邮件 (5.0+): qBittorrent mails with its saved settings, so unsaved edits to them must be saved first. */
function TestEmail(props: { section: Section; state: SettingsState }) {
  const [busy, setBusy] = createSignal(false)
  const ids = () => props.section.fields.map((f) => f.id)
  const unsaved = () => ids().some((id) => props.state.changed().has(id))
  const enabled = () => props.state.prefs()?.mail_notification_enabled === true
  const send = async () => {
    setBusy(true)
    try {
      await sendTestEmail()
      toast.success(st('test_email_sent'))
    } catch (e) {
      if (e instanceof ApiError && e.status === 404) toast.error(st('test_email_unsupported'))
      else reportError(e)
    } finally {
      setBusy(false)
    }
  }
  return (
    <Show when={apiAtLeast('2.11.0')}>
      <Button disabled={busy() || unsaved() || !enabled()} onClick={() => void send()}>
        {st('test_email')}
      </Button>
      <Show when={unsaved()}>
        <span class="mg-muted">{st('test_email_save_first')}</span>
      </Show>
    </Show>
  )
}

/** One fieldset of qBittorrent's options as a card: the fields the server has, in order, dependents indented. */
export function SettingsCard(props: { section: Section; state: SettingsState }) {
  const titleId = createUniqueId()
  const fields = createMemo(() => props.section.fields.filter((f) => !COMPANIONS.has(f.id) && props.state.present(f)))
  const hasScan = () => props.section.extra === 'scan-dirs' && !!props.state.prefs() && 'scan_dirs' in props.state.prefs()!
  const own = createMemo(() => new Set(props.section.fields.map((f) => f.id)))
  const indent = (f: FieldDef) => condKeys(f.dependsOn).some((k) => own().has(k))

  return (
    <Show when={fields().length > 0 || hasScan()}>
      <section class="mg-card st-card" aria-labelledby={titleId}>
        <h2 class="mg-card-title" id={titleId}>
          {sectionTitle(props.section)}
        </h2>
        <Show when={sectionNote(props.section)}>{(note) => <p class="mg-muted st-note">{note()}</p>}</Show>
        <Show when={props.section.warn}>
          {(key) => (
            <div class="mg-alert-box mg-alert-warning st-warn">
              <InfoBar>{st(key())}</InfoBar>
            </div>
          )}
        </Show>
        <Show when={hasScan()}>
          <ScanDirs value={props.state.prefs()?.scan_dirs} />
        </Show>
        <Show when={fields().length > 0}>
          <div class="mg-fields">
            <For each={fields()}>{(f) => <SettingField def={f} state={props.state} indent={indent(f)} />}</For>
          </div>
        </Show>
        <Show when={props.section.actions?.length}>
          <div class="mg-acts">
            <For each={props.section.actions}>
              {(a) =>
                a === 'test-email' ? (
                  <TestEmail section={props.section} state={props.state} />
                ) : (
                  <Button icon="rss" onClick={() => void navigateGuarded('/rss/rules')}>
                    {st('rss_rules')}
                  </Button>
                )
              }
            </For>
          </div>
        </Show>
      </section>
    </Show>
  )
}
