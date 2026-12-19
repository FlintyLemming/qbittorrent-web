import { createEffect, For, Match, on, Switch } from 'solid-js'
import { t } from '~/i18n'
import { reportError } from '~/lib/errors'
import { Icon } from '~/ui/Icon'
import { openContextMenu, type MenuItem } from '~/ui/Menu'
import { isMenuKey } from './grid'
import { activeJob, closeJobs, jobs, selectJob, startSearch, type Job } from './jobs'
import { categoryIdLabel, jobStatusText, pluginChoiceLabel } from './labels'
import { setDraft, setStartError } from './ui'

export const PANEL_ID = 'sr-panel'
export const tabId = (id: number): string => `sr-tab-${id}`

/**
 * One tab per search: its keywords, the results so far, a ring while it runs, and × (which stops it and deletes it on
 * the server). Arrow keys move between tabs, Delete closes one; the context menu stops, repeats or closes searches.
 */
export function JobTabs() {
  let strip!: HTMLDivElement

  const focusTab = (id: number | undefined) =>
    queueMicrotask(() => {
      const el = id === undefined ? null : strip.querySelector<HTMLElement>(`#${tabId(id)}`)
      // With no tab left, typing a new search is what comes next (not on touch screens: the keyboard would come up).
      const coarse = globalThis.matchMedia?.('(pointer: coarse)').matches ?? false
      ;(el ?? (coarse ? null : document.querySelector<HTMLElement>('.sr-bar .sr-q input')))?.focus()
    })

  // A new search's tab is added at the end of a strip that may scroll: the open tab is brought into view.
  createEffect(
    on(activeJob, (job) => {
      if (job) queueMicrotask(() => strip.querySelector(`#${tabId(job.id)}`)?.parentElement?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' }))
    }),
  )

  const close = (list: Job[], refocus: boolean) => {
    void closeJobs(list).catch(reportError)
    if (refocus) focusTab(activeJob()?.id)
  }

  const again = (job: Job) => {
    setDraft(job.pattern)
    setStartError(null)
    void startSearch(job.pattern, job.category, job.plugins).catch((e: unknown) => setStartError(e))
  }

  const items = (job: Job): MenuItem[] => {
    const list = jobs()
    const out: MenuItem[] = []
    if (job.polling)
      out.push({ id: 'stop', label: t('search.stop_search'), icon: 'stop', disabled: job.status() === 'stopping', onSelect: () => void job.stop().catch(reportError) })
    out.push(
      { id: 'again', label: t('search.search_again'), icon: 'retry', onSelect: () => again(job) },
      { separator: true },
      { id: 'close', label: t('common.close'), icon: 'close', shortcut: 'Del', onSelect: () => close([job], true) },
      { id: 'others', label: t('search.close_others'), disabled: list.length < 2, onSelect: () => close(list.filter((j) => j !== job), true) },
      { id: 'all', label: t('search.close_all'), danger: true, onSelect: () => close(list, true) },
    )
    return out
  }

  const onKey = (e: KeyboardEvent, job: Job) => {
    const list = jobs()
    const i = list.indexOf(job)
    let next: Job | undefined
    switch (e.key) {
      case 'ArrowRight':
        next = list[(i + 1) % list.length]
        break
      case 'ArrowLeft':
        next = list[(i - 1 + list.length) % list.length]
        break
      case 'Home':
        next = list[0]
        break
      case 'End':
        next = list[list.length - 1]
        break
      case 'Delete':
        e.preventDefault()
        close([job], true)
        return
      default:
        if (isMenuKey(e)) openContextMenu(e, items(job), { label: job.pattern })
        return
    }
    e.preventDefault()
    if (next) {
      selectJob(next.id)
      focusTab(next.id)
    }
  }

  return (
    <div ref={strip} class="sr-tabs" role="tablist" aria-label={t('search.jobs')}>
      <For each={jobs()}>
        {(job) => {
          const on = () => activeJob() === job
          const n = () => job.rows().length
          const busy = () => job.status() === 'running' || job.status() === 'stopping'
          return (
            <div
              class="sr-tab"
              role="presentation"
              classList={{ on: on(), bad: job.status() === 'failed' }}
              onMouseDown={(e) => e.button === 1 && e.preventDefault()} // no autoscroll: the middle button closes
              onAuxClick={(e) => {
                if (e.button !== 1) return
                e.preventDefault()
                close([job], false)
              }}
              onContextMenu={(e) => openContextMenu(e, items(job), { label: job.pattern })}
            >
              <button
                type="button"
                role="tab"
                id={tabId(job.id)}
                class="sr-tab-b"
                aria-selected={on()}
                aria-controls={on() ? PANEL_ID : undefined}
                aria-label={t('search.tab_aria', { q: job.pattern, n: n(), st: jobStatusText(job) })}
                title={t('search.tab_title', { q: job.pattern, cat: categoryIdLabel(job.category), plugins: pluginChoiceLabel(job.plugins) })}
                aria-keyshortcuts="Delete"
                tabindex={on() ? 0 : -1}
                onClick={() => selectJob(job.id)}
                onKeyDown={(e) => onKey(e, job)}
              >
                <Switch>
                  <Match when={busy()}>
                    <span class="spinner sr-spin" aria-hidden="true" />
                  </Match>
                  <Match when={job.status() === 'failed' || job.status() === 'gone'}>
                    <Icon name="warning" size={12} />
                  </Match>
                </Switch>
                <span class="sr-tab-q">{job.pattern}</span>
                <span class="tab-n">{n()}</span>
              </button>
              <button
                type="button"
                class="sr-tab-x"
                tabindex="-1"
                aria-label={t('search.close_job', { q: job.pattern })}
                title={t('common.close')}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => close([job], on())}
              >
                <Icon name="close" size={12} />
              </button>
            </div>
          )
        }}
      </For>
    </div>
  )
}
