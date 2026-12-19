import { createMemo, createSignal, onMount } from 'solid-js'
import { t } from '~/i18n'
import { reportError } from '~/lib/errors'
import { narrow } from '~/state/viewport'
import { Button } from '~/ui/Button'
import { Select } from '~/ui/Field'
import { SearchBox } from '~/ui/SearchBox'
import { activeJob, jobs, startSearch } from './jobs'
import { categoryLabel } from './labels'
import { displayName, scopePlugins, unionCategories } from './options'
import { plugins, pluginsState } from './plugins'
import { compareText } from './results'
import { categoryChoice, draft, pluginChoice, setCategoryChoice, setDraft, setPluginChoice, setStartError } from './ui'

/**
 * The search form (openlist-web's toolbar row): keywords, category, plugins, and 搜索 — which reads 停止 while the open
 * tab's search runs and the box still holds its keywords, as in qBittorrent.
 */
export function SearchBar() {
  const [busy, setBusy] = createSignal(false)
  let input: HTMLInputElement | undefined
  const ready = () => pluginsState() === 'ready'

  const pluginOptions = createMemo(() => [
    { value: 'all', label: t('search.plugins_all') },
    { value: 'enabled', label: t('search.plugins_enabled') },
    ...plugins()
      .filter((p) => p.enabled)
      .map((p) => ({ value: p.name, label: displayName(p) }))
      .sort((a, b) => compareText(a.label, b.label)),
  ])
  // A remembered plugin that has since been disabled or removed falls back to "enabled ones".
  const plugin = () => (!ready() || pluginOptions().some((o) => o.value === pluginChoice()) ? pluginChoice() : 'enabled')
  const scope = createMemo(() => scopePlugins(plugins(), plugin()))

  const categoryOptions = createMemo(() => [
    { value: 'all', label: t('search.cat_all') },
    ...unionCategories(scope())
      .map((c) => ({ value: c.id, label: categoryLabel(c) }))
      .sort((a, b) => compareText(a.label, b.label)),
  ])
  const category = () => (!ready() || categoryOptions().some((o) => o.value === categoryChoice()) ? categoryChoice() : 'all')

  const pattern = () => draft().trim()
  /** The button stops the open tab's search while it runs and the box still holds its keywords. */
  const stops = () => {
    const j = activeJob()
    return !!j && (j.status() === 'running' || j.status() === 'stopping') && j.pattern === pattern()
  }
  const noPlugins = () => ready() && scope().length === 0
  const disabled = () => busy() || (stops() ? activeJob()?.status() === 'stopping' : !pattern() || noPlugins())

  const submit = async () => {
    if (disabled()) return
    const job = activeJob()
    setBusy(true)
    try {
      if (job && stops()) {
        await job.stop().catch(reportError)
        return
      }
      setStartError(null)
      await startSearch(pattern(), category(), plugin()).catch((e: unknown) => setStartError(e))
    } finally {
      setBusy(false)
    }
  }

  onMount(() => {
    // Ready to type on arrival (not on touch screens, where focusing would bring up the keyboard).
    if (!narrow() && jobs().length === 0 && !globalThis.matchMedia?.('(pointer: coarse)').matches) input?.focus()
  })

  return (
    <div class="bar2 sr-bar" role="search" aria-label={t('search.bar')}>
      <SearchBox
        class="sr-q"
        value={draft()}
        onInput={setDraft}
        placeholder={t('search.pattern')}
        ref={(el) => {
          input = el
          el.setAttribute('enterkeyhint', 'search')
          el.autocomplete = 'off'
        }}
        onKeyDown={(e) => {
          // Enter confirms an IME's candidate while composing (keyCode 229 in Safari): that one must not search.
          if (e.key !== 'Enter' || e.isComposing || e.keyCode === 229) return
          e.preventDefault()
          void submit()
        }}
      />
      <Select aria-label={t('search.category')} value={category()} options={categoryOptions()} onChange={setCategoryChoice} />
      <Select aria-label={t('search.plugin')} value={plugin()} options={pluginOptions()} onChange={setPluginChoice} />
      <Button
        class="sr-go"
        variant="primary"
        icon={stops() ? 'stop' : 'search'}
        disabled={disabled()}
        title={noPlugins() && !stops() ? t('search.no_plugins_in_scope') : undefined}
        onClick={() => void submit()}
      >
        {stops() ? t('search.stop') : t('search.start')}
      </Button>
    </div>
  )
}
