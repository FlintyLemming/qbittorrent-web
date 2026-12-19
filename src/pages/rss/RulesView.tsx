import { batch, createEffect, createMemo, createSignal, Match, on, onCleanup, onMount, Show, Switch, untrack } from 'solid-js'
import * as rssApi from '~/api/rss'
import type { RssRule } from '~/api/types'
import { t } from '~/i18n'
import { errorText, reportError } from '~/lib/errors'
import { persisted } from '~/state/persist'
import { setLeaveGuard, type Route } from '~/state/router'
import { narrow } from '~/state/viewport'
import { Button, IconButton } from '~/ui/Button'
import { confirmDialog, promptDialog } from '~/ui/Dialog'
import { InfoBar, LoadError, Spinner } from '~/ui/Feedback'
import { Icon } from '~/ui/Icon'
import { openContextMenu, openMenuFrom, type MenuItem } from '~/ui/Menu'
import { Splitter } from '~/ui/Splitter'
import { toast } from '~/ui/Toast'
import type { LoadStatus } from './feedsStore'
import { buildTree, feedsOf, type FeedNode } from './model'
import { createMedia, createPanes } from './panes'
import { RuleEditor } from './RuleEditor'
import { RuleList } from './RuleList'
import { RulePreview, type PreviewStatus } from './RulePreview'
import { emptyRule, formsEqual, formToRule, keepsRulesView, ruleToForm, sortRuleNames, validEpisodeFilter, type RuleForm } from './rules'

const LIST = { min: 160, max: 420, def: 240 }
const PREVIEW = { min: 220, max: 560, def: 320 }
const isWidth = (n: number) => typeof n === 'number' && Number.isFinite(n) && n > 0
const own = (o: object | null | undefined, k: string): boolean => !!o && !!k && Object.prototype.hasOwnProperty.call(o, k)

type Pane = 'list' | 'edit'

/**
 * 下载规则 (qBittorrent's RSS downloader): the rules with their 启用 boxes | the selected rule's editor | the articles it
 * matches (below the editor when the window is too narrow for a third pane). Unsaved edits are tracked against the
 * saved rule; switching rules or leaving the page asks first.
 */
export function RulesView() {
  const [rules, setRules] = createSignal<Record<string, RssRule> | null>(null)
  const [status, setStatus] = createSignal<LoadStatus>('loading')
  const [loadErr, setLoadErr] = createSignal('')
  const [feeds, setFeeds] = createSignal<FeedNode[] | null>(null)
  const [selected, setSelected] = persisted<string>('rss.rule', '', (v) => typeof v === 'string')
  const [listW, setListW] = persisted('rss.rules.width', LIST.def, isWidth, 'rss.rulesW')
  const [previewW, setPreviewW] = persisted('rss.preview.width', PREVIEW.def, isWidth, 'rss.previewW')
  const wide = createMedia('(min-width: 1200px)', true)
  const panes = createPanes<Pane>('/rss/rules', ['list', 'edit'])
  const phone = () => narrow()

  let loads = 0
  async function load(): Promise<void> {
    const mine = ++loads
    try {
      const [r, items] = await Promise.all([rssApi.rules(), rssApi.items(false).catch(() => null)])
      if (mine !== loads) return
      batch(() => {
        setRules(r)
        if (items) setFeeds(feedsOf(buildTree(items)))
        else if (!feeds()) setFeeds([])
        setStatus('ready')
        setLoadErr('')
      })
    } catch (e) {
      if (mine !== loads) return
      setLoadErr(errorText(e))
      if (!rules()) setStatus('error')
    }
  }
  onMount(() => void load())
  /** After a failed first load: the spinner again while it asks. */
  const retry = () => {
    if (!rules()) setStatus('loading')
    void load()
  }

  const names = createMemo(() => sortRuleNames(Object.keys(rules() ?? {})))
  // The remembered rule is gone (renamed or deleted elsewhere): the first one instead.
  createEffect(() => {
    const r = rules()
    if (r && !own(r, selected())) setSelected(names()[0] ?? '')
  })
  const saved = (): RssRule | undefined => {
    const r = rules()
    return own(r, selected()) ? r![selected()] : undefined
  }

  // ---- The draft ----

  const baseline = createMemo(() => {
    const s = saved()
    return s ? ruleToForm(s) : null
  })
  const [draft, setDraft] = createSignal<RuleForm | null>(null)
  let lastName = ''
  let lastBase: RuleForm | null = null
  /** A rename keeps the edits: the draft carries over to the new name. */
  let carry: string | null = null
  /** After a save: the draft becomes the saved rule whatever the comparison says. */
  let reset = false
  createEffect(
    on([selected, baseline], ([name, base]) => {
      const d = untrack(draft)
      const edited = !!d && !!lastBase && !formsEqual(d, lastBase)
      const keep = edited && !reset && (name === lastName || carry === name)
      if (!keep) setDraft(base)
      lastName = name
      lastBase = base
      carry = null
      reset = false
    }),
  )
  const dirty = createMemo(() => {
    const d = draft()
    const b = baseline()
    return !!d && !!b && !formsEqual(d, b)
  })
  const [saving, setSaving] = createSignal(false)
  const canSave = () => dirty() && !saving() && validEpisodeFilter(draft()?.episodeFilter ?? '')
  const update = <K extends keyof RuleForm>(key: K, value: RuleForm[K]) => setDraft((d) => (d ? { ...d, [key]: value } : d))

  const confirmDiscard = () =>
    confirmDialog({ title: t('rss.unsaved_title'), message: t('rss.unsaved_msg', { name: selected() }), okText: t('rss.discard'), danger: true })
  // Moves that keep this view (the phone's list ⇄ editor panes, Back included) keep the draft too: only leaving asks.
  const guard = (to: Route) => keepsRulesView(to) || confirmDiscard()
  createEffect(() => setLeaveGuard(dirty() ? guard : null))
  const onUnload = (e: BeforeUnloadEvent) => {
    if (!dirty()) return
    e.preventDefault()
    e.returnValue = ''
  }
  window.addEventListener('beforeunload', onUnload)
  onCleanup(() => {
    setLeaveGuard(null)
    window.removeEventListener('beforeunload', onUnload)
  })

  async function save(): Promise<void> {
    const name = selected()
    const d = draft()
    const s = saved()
    if (!d || !s || !canSave()) return
    setSaving(true)
    try {
      const def = formToRule(d, s)
      await rssApi.setRule(name, def)
      // The draft becomes the saved rule, unless it was edited (or another rule picked) while the save was under way.
      const now = untrack(draft)
      reset = untrack(selected) === name && !!now && formsEqual(now, d)
      setRules((r) => ({ ...r, [name]: def as RssRule }))
      toast.success(t('rss.rule_saved', { name }))
      void load()
      void loadPreview(name)
    } catch (e) {
      reportError(e)
    } finally {
      setSaving(false)
    }
  }

  // ---- Rule actions ----

  const nameProblem = (v: string, self?: string) => {
    const n = v.trim()
    if (!n) return t('rss.rule_name_empty')
    if (n !== self && own(rules(), n)) return t('rss.rule_name_taken')
    return null
  }

  async function pick(name: string): Promise<void> {
    if (name !== selected()) {
      if (dirty() && !(await confirmDiscard())) return
      setSelected(name)
    }
    if (phone()) panes.go('edit')
  }

  async function addRule(): Promise<void> {
    if (dirty() && !(await confirmDiscard())) return
    const v = await promptDialog({
      title: t('rss.new_rule'),
      label: t('rss.rule_name'),
      validate: (x) => nameProblem(x),
      submit: async (x) => {
        const name = x.trim()
        const def = emptyRule()
        await rssApi.setRule(name, def)
        batch(() => {
          setRules((r) => ({ ...r, [name]: def as RssRule }))
          setSelected(name)
        })
      },
    })
    if (v === null) return
    if (phone()) panes.go('edit')
    void load()
  }

  async function renameRule(name: string): Promise<void> {
    const v = await promptDialog({
      title: t('rss.rename_rule'),
      label: t('rss.rule_name'),
      initial: name,
      validate: (x) => nameProblem(x, name),
      submit: async (x) => {
        const next = x.trim()
        if (next === name) return
        await rssApi.renameRule(name, next)
        batch(() => {
          if (selected() === name) carry = next
          // fromEntries defines own keys: a rule may be called "__proto__".
          setRules((r) => Object.fromEntries(Object.entries(r ?? {}).map(([k, rule]) => [k === name ? next : k, rule])))
          if (selected() === name) setSelected(next)
        })
      },
    })
    if (v !== null && v.trim() !== name) void load()
  }

  async function deleteRule(name: string): Promise<void> {
    const ok = await confirmDialog({ title: t('rss.delete_rule_title'), message: t('rss.delete_rule_msg', { name }), okText: t('common.delete'), danger: true })
    if (!ok) return
    try {
      await rssApi.removeRule(name)
      const shown = selected() === name
      if (shown) reset = true
      setRules((r) => {
        const out = { ...r }
        delete out[name]
        return out
      })
      if (shown && phone() && panes.pane() === 'edit') panes.back()
      void load()
    } catch (e) {
      reportError(e)
    }
  }

  async function setEnabled(name: string, enabled: boolean): Promise<void> {
    const rule = rules()?.[name]
    if (!rule) return
    const next = { ...rule, enabled }
    setRules((r) => ({ ...r, [name]: next }))
    try {
      await rssApi.setRule(name, next)
    } catch (e) {
      reportError(e)
      void load()
    }
  }

  const ruleMenu = (name: string): MenuItem[] => [
    { id: 'rename', label: t('common.rename') + '…', icon: 'edit', shortcut: 'F2', onSelect: () => void renameRule(name) },
    { id: 'delete', label: t('common.delete') + '…', icon: 'delete', danger: true, shortcut: 'Del', onSelect: () => void deleteRule(name) },
  ]
  const showMenu = (e: MouseEvent | KeyboardEvent, name: string, at?: { x: number; y: number }) =>
    openContextMenu(e, ruleMenu(name), { label: name, at })

  // ---- Matching articles ----

  const [preview, setPreview] = createSignal<{ name: string; data: Record<string, string[]> } | null>(null)
  const [pStatus, setPStatus] = createSignal<PreviewStatus>('idle')
  const [pError, setPError] = createSignal('')
  let pseq = 0
  async function loadPreview(name: string): Promise<void> {
    const mine = ++pseq
    if (!name) {
      setPreview(null)
      setPStatus('idle')
      return
    }
    setPStatus('loading')
    try {
      const data = await rssApi.matchingArticles(name)
      if (mine !== pseq) return
      setPreview({ name, data: data && typeof data === 'object' ? data : {} })
      setPStatus('ready')
    } catch (e) {
      if (mine !== pseq) return
      setPError(errorText(e))
      setPStatus('error')
    }
  }
  // Once per rule shown (the memo ignores reloads of the list that leave it in place); a save asks again itself.
  const previewFor = createMemo(() => (saved() ? selected() : ''))
  createEffect(on(previewFor, (name) => void loadPreview(name)))
  const previewData = () => {
    const p = preview()
    return p && p.name === selected() ? p.data : null
  }
  const previewView = () => (
    <RulePreview status={pStatus()} data={previewData()} error={pError()} dirty={dirty()} onRefresh={() => void loadPreview(selected())} />
  )

  // ---- Layout ----

  const pane = createMemo<Pane>(() => (panes.pane() === 'edit' && saved() ? 'edit' : 'list'))
  const threePanes = () => wide() && !phone()

  const editor = () => (
    <Show
      when={saved() && draft()}
      fallback={
        <div class="empty">
          <span class="empty-art">
            <Icon name="filter" size={40} />
          </span>
          <div class="empty-hint">{names().length ? t('rss.pick_rule') : t('rss.no_rules_hint')}</div>
        </div>
      }
    >
      <RuleEditor
        name={selected()}
        form={draft()!}
        saved={saved()!}
        feeds={feeds()}
        update={update}
        dirty={dirty()}
        saving={saving()}
        canSave={canSave()}
        onSave={() => void save()}
        onRevert={() => setDraft(baseline())}
        after={threePanes() ? undefined : <section class="mg-card rs-prev-card">{previewView()}</section>}
      />
    </Show>
  )

  return (
    <div class="rs-rulesview">
      <div class="rs-tools">
        <div class="bar2" role="toolbar" aria-label={t('rss.toolbar')}>
          <Switch>
            <Match when={phone() && pane() === 'edit'}>
              <IconButton icon="back" label={t('rss.back')} onClick={() => panes.back()} />
              <span class="rs-tools-title">{selected()}</span>
              <div class="sp" />
              <IconButton icon="more" label={t('common.more')} aria-haspopup="menu" onClick={(e) => openMenuFrom(e, ruleMenu(selected()))} />
            </Match>
            <Match when={true}>
              <Button variant="primary" icon="plus" disabled={!rules()} onClick={() => void addRule()}>
                {t('rss.new_rule')}
              </Button>
              <Show when={!phone()}>
                <Button icon="edit" disabled={!saved()} onClick={() => void renameRule(selected())}>
                  {t('common.rename')}
                </Button>
                <Button icon="delete" disabled={!saved()} onClick={() => void deleteRule(selected())}>
                  {t('common.delete')}
                </Button>
              </Show>
              <div class="sp" />
              <IconButton icon="refresh" label={t('rss.reload_rules')} onClick={retry} />
            </Match>
          </Switch>
        </div>
      </div>
      <Show when={loadErr() && rules()}>
        <InfoBar role="alert">{t('rss.rules_stale', { msg: loadErr() })}</InfoBar>
      </Show>
      <Switch>
        <Match when={status() === 'loading'}>
          <div class="fp-center">
            <Spinner />
          </div>
        </Match>
        <Match when={status() === 'error'}>
          <LoadError title={t('rss.rules_failed')} message={loadErr()} onRetry={retry} />
        </Match>
        <Match when={rules()}>
          {(r) => (
            <div class="rs-body" data-pane={phone() ? pane() : undefined}>
              <aside class="side rs-side rs-rules-side" style={phone() ? undefined : { width: `${listW()}px` }}>
                <Show
                  when={names().length > 0}
                  fallback={
                    <div class="rs-tree-note">
                      <span>{t('rss.no_rules')}</span>
                    </div>
                  }
                >
                  <RuleList
                    names={names()}
                    rules={r()}
                    selected={selected()}
                    dirty={dirty()}
                    onPick={(n) => void pick(n)}
                    onToggle={(n, on) => void setEnabled(n, on)}
                    onMenu={showMenu}
                    onDelete={(n) => void deleteRule(n)}
                    onRename={(n) => void renameRule(n)}
                  />
                </Show>
              </aside>
              <Splitter dir="x" value={listW()} min={LIST.min} max={LIST.max} onChange={setListW} label={t('rss.resize_rules')} />
              <section class="rs-editor mg-scroll" aria-label={t('rss.rule_editor')}>
                {editor()}
              </section>
              <Show when={threePanes() && saved()}>
                <Splitter dir="x" invert value={previewW()} min={PREVIEW.min} max={PREVIEW.max} onChange={setPreviewW} label={t('rss.resize_preview')} />
                <aside class="rs-prev" style={{ width: `${previewW()}px` }} aria-label={t('rss.preview')}>
                  {previewView()}
                </aside>
              </Show>
            </div>
          )}
        </Match>
      </Switch>
    </div>
  )
}
