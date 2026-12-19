import { createEffect, createMemo, For, Match, on, onCleanup, Show, Switch } from 'solid-js'
import { navigate } from '~/state/router'
import { narrow } from '~/state/viewport'
import { Button } from '~/ui/Button'
import { InfoBar, LoadError, Spinner } from '~/ui/Feedback'
import { setFocusHome } from '~/ui/focus'
import { DEFAULT_GROUP, groupOf, groupOfField, SECTIONS, type GroupId } from './groups'
import { SettingsCard } from './SettingsCard'
import { SettingsNavSelect, SettingsSide } from './SettingsNav'
import { createSettingsState, type SettingsState } from './state'
import { st } from './strings'

const FOCUSABLE = 'input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled])'

/** The form of one group: its cards, the error banner and the sticky save bar. */
function GroupForm(props: { group: GroupId; state: SettingsState; onInvalid: () => void }) {
  const sections = () => SECTIONS[props.group]
  const anyShown = createMemo(() => sections().some((s) => s.fields.some((f) => props.state.present(f)) || (s.extra && !!props.state.prefs()?.scan_dirs)))
  const banner = () =>
    props.state.saveError() || (props.state.attempted() && props.state.errors().size > 0 ? st('fix_n', { n: props.state.errors().size }) : '')

  const submit = async () => {
    if ((await props.state.save()) === 'invalid') props.onInvalid()
  }
  const onKeyDown = (e: KeyboardEvent) => {
    // Ctrl/⌘+S saves, as in a desktop dialog, instead of saving the web page.
    if ((e.ctrlKey || e.metaKey) && !e.altKey && e.key.toLowerCase() === 's') {
      e.preventDefault()
      void submit()
    }
  }

  return (
    <form
      class="mg-sform st-form"
      novalidate
      aria-busy={props.state.saving() ? 'true' : undefined}
      onSubmit={(e) => {
        e.preventDefault()
        void submit()
      }}
      onKeyDown={onKeyDown}
    >
      <div class="mg-head">
        <h1 class="mg-title">
          {st('title')} · {st(`g.${props.group}`)}
        </h1>
      </div>
      <Show when={banner()}>
        {(msg) => (
          <div class="mg-alert-box mg-alert-danger">
            <InfoBar role="alert">{msg()}</InfoBar>
          </div>
        )}
      </Show>
      <Show when={anyShown()} fallback={<p class="mg-card mg-muted">{st('empty_group')}</p>}>
        <For each={sections()}>{(s) => <SettingsCard section={s} state={props.state} />}</For>
      </Show>
      <div class="mg-sticky-bar st-bar">
        <Button type="submit" variant="primary" disabled={!props.state.dirty() || props.state.saving()}>
          {st('save')}
        </Button>
        <Button disabled={!props.state.dirty() || props.state.saving()} onClick={() => props.state.revert()}>
          {st('revert')}
        </Button>
        <Show when={props.state.saving()}>
          <Spinner delay={0} />
        </Show>
        {/* Always in the page: a live region added together with its text is not read out. */}
        <span class="mg-muted st-pending" role="status">
          {!props.state.saving() && props.state.dirty() ? st('pending', { n: props.state.changed().size }) : ''}
        </span>
      </div>
    </form>
  )
}

/** #/settings/<group>: qBittorrent's options, a page per group of its options dialog, in openlist-web's manage look. */
export default function SettingsPage(props: { sub: string }) {
  const group = createMemo<GroupId>(() => groupOf(props.sub) ?? DEFAULT_GROUP)
  const state = createSettingsState(group)
  void state.load()

  // '' and unknown groups land on 下载, without leaving the bad address in the history.
  createEffect(() => {
    if (!groupOf(props.sub)) navigate(`/settings/${DEFAULT_GROUP}`, { replace: true })
  })

  let mainEl: HTMLElement | undefined
  let scrollEl: HTMLDivElement | undefined
  onCleanup(setFocusHome(() => mainEl ?? null))
  createEffect(on(group, () => scrollEl && (scrollEl.scrollTop = 0), { defer: true }))

  /** Brings the first invalid field into view: in this group if it has one, else in the group that does. */
  function revealError(): void {
    const ids = [...state.errors().keys()]
    const id = ids.find((i) => groupOfField(i) === group()) ?? ids[0]
    if (!id) return
    const g = groupOfField(id)
    if (g && g !== group()) navigate(`/settings/${g}`)
    // After the group's cards have rendered.
    setTimeout(() => {
      const box = mainEl?.querySelector<HTMLElement>(`[data-field="${id}"]`)
      box?.scrollIntoView?.({ block: 'center' })
      box?.querySelector<HTMLElement>(FOCUSABLE)?.focus()
    })
  }

  return (
    <div class="mg st">
      <Show when={!narrow()}>
        <SettingsSide group={group()} dirty={state.dirtyGroups()} />
      </Show>
      <section class="mg-main" tabindex="-1" ref={mainEl}>
        <Show when={narrow()}>
          <SettingsNavSelect group={group()} dirty={state.dirtyGroups()} />
        </Show>
        <div class="mg-scroll" ref={scrollEl}>
          <div class="mg-form">
            <Switch>
              <Match when={state.phase() === 'loading'}>
                <div class="st-center">
                  <Spinner />
                </div>
              </Match>
              <Match when={state.phase() === 'error'}>
                <div class="st-center">
                  <LoadError title={st('load_failed')} message={state.loadError()} onRetry={() => void state.load()} />
                </div>
              </Match>
              <Match when={state.phase() === 'ready'}>
                <GroupForm group={group()} state={state} onInvalid={revealError} />
              </Match>
            </Switch>
          </div>
        </div>
      </section>
    </div>
  )
}
