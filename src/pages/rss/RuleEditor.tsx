import { createEffect, createMemo, createSignal, createUniqueId, For, on, Show, type JSX } from 'solid-js'
import type { RssRule } from '~/api/types'
import { t } from '~/i18n'
import { categorySavePath } from '~/lib/paths'
import { pref } from '~/state/qbprefs'
import { categoryList, sync } from '~/state/sync'
import { Button } from '~/ui/Button'
import { Spinner } from '~/ui/Feedback'
import { Checkbox, Select, TextInput } from '~/ui/Field'
import { PathInput } from '~/ui/PathInput'
import { TagPicker } from '~/ui/TagPicker'
import { SEP, type FeedNode } from './model'
import {
  daysSince,
  regexProblem,
  validEpisodeFilter,
  type AddStopped,
  type ContentLayout,
  type RuleForm,
} from './rules'

export interface RuleEditorProps {
  name: string
  form: RuleForm
  saved: RssRule
  /** Every feed (for 应用于订阅源); null while loading. */
  feeds: readonly FeedNode[] | null
  update: <K extends keyof RuleForm>(key: K, value: RuleForm[K]) => void
  dirty: boolean
  saving: boolean
  canSave: boolean
  onSave: () => void
  onRevert: () => void
  /** Below the cards: the preview when there is no room for its own pane. */
  after?: JSX.Element
}

/**
 * A label above its control, with optional help and error lines (the settings form's look). `labelId` names the label
 * for a control that is not a form field (a group of chips).
 */
function Field(props: {
  label: string
  help?: string
  error?: string | null
  warn?: string | null
  wide?: boolean
  children: JSX.Element
  for?: string
  labelId?: string
}) {
  return (
    <div class="mg-field" classList={{ 'mg-field-wide': !!props.wide }}>
      <label class="mg-field-lbl" id={props.labelId} for={props.for}>
        {props.label}
      </label>
      {props.children}
      <Show when={props.error}>
        <span class="mg-field-err" role="alert">{props.error}</span>
      </Show>
      <Show when={!props.error && props.warn}>
        <span class="rs-warn">{props.warn}</span>
      </Show>
      <Show when={props.help}>
        <span class="mg-field-help">{props.help}</span>
      </Show>
    </div>
  )
}

/**
 * The rule's definition: what it matches (must / must not contain, regex, episode filter, smart filter, ignore days),
 * how matches are added (category, tags, save path, stopped, content layout) and which feeds it reads. Saved with the
 * sticky bar at the bottom (Ctrl/⌘+S too), as the settings page is.
 */
export function RuleEditor(props: RuleEditorProps) {
  const uid = createUniqueId()
  const id = (k: string) => `${uid}-${k}`
  const [episodeHelp, setEpisodeHelp] = createSignal(false)

  const [daysText, setDaysText] = createSignal(String(props.form.ignoreDays))
  createEffect(on(() => props.form.ignoreDays, (n) => (parseInt(daysText(), 10) || 0) !== n && setDaysText(String(n))))

  const episodeBad = () => !validEpisodeFilter(props.form.episodeFilter)
  const regexWarn = () => {
    if (!props.form.useRegex) return null
    const p = regexProblem(props.form.mustContain) ?? regexProblem(props.form.mustNotContain)
    return p ? t('rss.regex_warn', { msg: p }) : null
  }
  const lastMatch = () => {
    const d = daysSince(props.saved.lastMatch, Date.now())
    return d === null ? t('rss.last_match_unknown') : t('rss.last_match_days', { n: d })
  }

  const categories = createMemo(() => {
    const names = categoryList().map((c) => c.name)
    const cur = props.form.category
    if (cur && !names.includes(cur)) names.push(cur)
    return [{ value: '', label: t('common.none') }, ...names.map((n) => ({ value: n, label: n }))]
  })
  /** Save paths to offer: the chosen category's, the default one, then every other category's. */
  const pathSuggestions = createMemo(() => {
    const base = pref<string>('save_path', '')
    const own = props.form.category ? [categorySavePath(sync.categories[props.form.category], base)] : []
    const rest = categoryList().map((c) => categorySavePath(c, base))
    return [...new Set([...own, base, ...rest])].filter(Boolean)
  })

  /** Every feed, then URLs the rule names that are no longer feeds (they stay unless unticked). */
  const feedChoices = createMemo(() => {
    const feeds = props.feeds ?? []
    const known = new Set(feeds.map((f) => f.url))
    const gone = props.form.affectedFeeds.filter((u) => !known.has(u))
    return [
      ...feeds.map((f) => ({ url: f.url, label: f.path.split(SEP).join(' / '), gone: false })),
      ...gone.map((u) => ({ url: u, label: u, gone: true })),
    ]
  })
  const setFeed = (url: string, on: boolean) => {
    const cur = props.form.affectedFeeds
    const next = on ? [...cur, url] : cur.filter((u) => u !== url)
    props.update('affectedFeeds', [...new Set(next)].sort())
  }
  const allFeeds = () => (props.feeds ?? []).map((f) => f.url)

  const onKeyDown = (e: KeyboardEvent) => {
    if ((e.ctrlKey || e.metaKey) && !e.altKey && e.key.toLowerCase() === 's') {
      e.preventDefault()
      if (props.canSave) props.onSave()
    }
  }

  return (
    <div class="mg-form rs-form" onKeyDown={onKeyDown}>
      <div class="mg-sform">
        <div class="mg-head">
          <h2 class="mg-title rs-rule-title" title={props.name}>
            {props.name}
          </h2>
          <span class="rs-last">{lastMatch()}</span>
        </div>

        <section class="mg-card" aria-labelledby={id('match')}>
          <h3 class="mg-card-title" id={id('match')}>
            {t('rss.sec_match')}
          </h3>
          <div class="mg-fgrid">
            <Field label={t('rss.must_contain')} for={id('mc')} warn={regexWarn()}>
              <TextInput id={id('mc')} mono value={props.form.mustContain} onInput={(v) => props.update('mustContain', v)} autocomplete="off" spellcheck={false} />
            </Field>
            <Field label={t('rss.must_not_contain')} for={id('mnc')}>
              <TextInput id={id('mnc')} mono value={props.form.mustNotContain} onInput={(v) => props.update('mustNotContain', v)} autocomplete="off" spellcheck={false} />
            </Field>
            <div class="mg-field mg-field-wide">
              <Checkbox checked={props.form.useRegex} onChange={(v) => props.update('useRegex', v)} label={t('rss.use_regex')} />
              <span class="mg-field-help">{props.form.useRegex ? t('rss.regex_help') : t('rss.wildcard_help')}</span>
            </div>
            <Field
              label={t('rss.episode_filter')}
              for={id('ep')}
              wide
              error={episodeBad() ? t('rss.episode_invalid') : null}
              help={episodeHelp() ? t('rss.episode_help') : undefined}
            >
              <div class="mg-row">
                <TextInput
                  id={id('ep')}
                  mono
                  value={props.form.episodeFilter}
                  onInput={(v) => props.update('episodeFilter', v)}
                  placeholder="1x2;8-15;5;30-;"
                  aria-invalid={episodeBad() ? 'true' : undefined}
                  autocomplete="off"
                  spellcheck={false}
                />
                <Button icon="info" aria-expanded={episodeHelp()} onClick={() => setEpisodeHelp((v) => !v)}>
                  {t('rss.episode_help_btn')}
                </Button>
              </div>
            </Field>
            <div class="mg-field mg-field-wide">
              <Checkbox checked={props.form.smartFilter} onChange={(v) => props.update('smartFilter', v)} label={t('rss.smart_filter')} />
              <span class="mg-field-help">{t('rss.smart_filter_help')}</span>
            </div>
            <Field label={t('rss.ignore_days')} for={id('days')} help={t('rss.ignore_days_help')}>
              <div class="mg-row rs-days">
                <TextInput
                  id={id('days')}
                  type="number"
                  min="0"
                  step="1"
                  inputmode="numeric"
                  value={daysText()}
                  onInput={(v) => {
                    setDaysText(v)
                    const n = parseInt(v, 10)
                    props.update('ignoreDays', Number.isFinite(n) && n > 0 ? n : 0)
                  }}
                />
                <span class="rs-unit">{t('rss.days')}</span>
              </div>
            </Field>
          </div>
        </section>

        <section class="mg-card" aria-labelledby={id('add')}>
          <h3 class="mg-card-title" id={id('add')}>
            {t('rss.sec_add')}
          </h3>
          <div class="mg-fgrid">
            <Field label={t('rss.category')} for={id('cat')}>
              <Select id={id('cat')} value={props.form.category} options={categories()} onChange={(v) => props.update('category', v)} />
            </Field>
            <Field label={t('rss.add_stopped')} for={id('stopped')}>
              <Select
                id={id('stopped')}
                value={props.form.addStopped}
                options={[
                  { value: 'default', label: t('rss.use_global') },
                  { value: 'yes', label: t('rss.always') },
                  { value: 'no', label: t('rss.never') },
                ]}
                onChange={(v) => props.update('addStopped', v as AddStopped)}
              />
            </Field>
            <Field label={t('rss.tags')} labelId={id('tags')} wide>
              <TagPicker value={props.form.tags} onChange={(tags) => props.update('tags', tags)} labelledBy={id('tags')} />
            </Field>
            <div class="mg-field mg-field-wide">
              <Checkbox checked={props.form.useSavePath} onChange={(v) => props.update('useSavePath', v)} label={t('rss.save_elsewhere')} />
              <PathInput
                value={props.form.savePath}
                onInput={(v) => props.update('savePath', v)}
                disabled={!props.form.useSavePath}
                placeholder={pref<string>('save_path', '')}
                aria-label={t('rss.save_path')}
                suggestions={pathSuggestions()}
              />
            </div>
            <Field label={t('rss.content_layout')} for={id('layout')}>
              <Select
                id={id('layout')}
                value={props.form.contentLayout}
                options={[
                  { value: 'default', label: t('rss.use_global') },
                  { value: 'Original', label: t('rss.layout_original') },
                  { value: 'Subfolder', label: t('rss.layout_subfolder') },
                  { value: 'NoSubfolder', label: t('rss.layout_nosubfolder') },
                ]}
                onChange={(v) => props.update('contentLayout', v as ContentLayout)}
              />
            </Field>
          </div>
        </section>

        <section class="mg-card" aria-labelledby={id('feeds')}>
          <div class="mg-card-head">
            <h3 class="mg-card-title" id={id('feeds')}>
              {t('rss.sec_feeds')}
            </h3>
            <Show when={(props.feeds?.length ?? 0) > 1}>
              <span class="mg-sh-acts">
                <Button onClick={() => props.update('affectedFeeds', [...new Set([...props.form.affectedFeeds, ...allFeeds()])].sort())}>
                  {t('common.select_all')}
                </Button>
                <Button onClick={() => props.update('affectedFeeds', [])}>{t('rss.select_none')}</Button>
              </span>
            </Show>
          </div>
          <Show
            when={props.feeds}
            fallback={<Spinner />}
          >
            <Show when={feedChoices().length > 0} fallback={<p class="mg-muted">{t('rss.no_feeds_for_rule')}</p>}>
              <div class="rs-feedchecks" role="group" aria-labelledby={id('feeds')}>
                <For each={feedChoices()}>
                  {(f) => (
                    <div class="rs-feedcheck" classList={{ 'rs-gone': f.gone }} title={f.gone ? t('rss.feed_gone') : f.url}>
                      <Checkbox checked={props.form.affectedFeeds.includes(f.url)} onChange={(v) => setFeed(f.url, v)} label={f.label} />
                    </div>
                  )}
                </For>
              </div>
              <Show when={props.form.affectedFeeds.length === 0}>
                <p class="mg-muted rs-warn">{t('rss.no_feed_selected')}</p>
              </Show>
            </Show>
          </Show>
        </section>

        {props.after}

        <div class="mg-sticky-bar rs-savebar">
          <Button variant="primary" disabled={!props.canSave} onClick={() => props.onSave()}>
            {props.saving ? t('rss.saving') : t('rss.save')}
          </Button>
          <Button disabled={!props.dirty || props.saving} onClick={() => props.onRevert()}>
            {t('rss.revert')}
          </Button>
          <span class="rs-save-note" role="status">
            {episodeBad() ? t('rss.fix_errors') : props.dirty ? t('rss.unsaved') : ''}
          </span>
        </div>
      </div>
    </div>
  )
}
