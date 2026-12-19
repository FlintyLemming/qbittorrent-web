import { For, Show } from 'solid-js'
import type { RssRule } from '~/api/types'
import { t } from '~/i18n'
import { Icon } from '~/ui/Icon'

export interface RuleListProps {
  names: readonly string[]
  rules: Record<string, RssRule>
  selected: string
  /** The selected rule has unsaved edits: a dot marks it. */
  dirty: boolean
  onPick: (name: string) => void
  onToggle: (name: string, enabled: boolean) => void
  onMenu: (e: MouseEvent | KeyboardEvent, name: string, at?: { x: number; y: number }) => void
  onDelete: (name: string) => void
  onRename: (name: string) => void
}

/**
 * The download rules, each with its 启用 box (saved at once, as in qBittorrent) and its name (opens it in the editor).
 * ↑/↓ move between rules, Delete / F2 / the menu key act on the focused one.
 */
export function RuleList(props: RuleListProps) {
  const onKeyDown = (e: KeyboardEvent & { currentTarget: HTMLElement }) => {
    const btn = (e.target as HTMLElement).closest<HTMLElement>('.rs-rule-name')
    if (!btn || e.altKey || e.ctrlKey || e.metaKey) return
    const all = [...e.currentTarget.querySelectorAll<HTMLElement>('.rs-rule-name')]
    const i = all.indexOf(btn)
    const name = btn.dataset.name!
    let to: HTMLElement | undefined
    if (e.key === 'ContextMenu' || (e.key === 'F10' && e.shiftKey)) {
      const r = btn.getBoundingClientRect()
      props.onMenu(e, name, { x: r.left + 24, y: r.bottom })
      e.preventDefault()
      return
    }
    switch (e.key) {
      case 'ArrowDown': to = all[i + 1]; break
      case 'ArrowUp': to = all[i - 1]; break
      case 'Home': to = all[0]; break
      case 'End': to = all[all.length - 1]; break
      case 'Delete': props.onDelete(name); break
      case 'F2': props.onRename(name); break
      default: return
    }
    e.preventDefault()
    if (to) {
      to.focus()
      props.onPick(to.dataset.name!)
    }
  }

  return (
    <ul class="rs-rules" aria-label={t('rss.rules')} onKeyDown={onKeyDown}>
      <For each={props.names}>
        {(name) => {
          const rule = () => props.rules[name]
          const on = () => props.selected === name
          return (
            <li
              class="ti rs-rule"
              classList={{ on: on(), 'rs-disabled': !rule()?.enabled }}
              onContextMenu={(e) => {
                e.preventDefault()
                props.onMenu(e, name)
              }}
            >
              <input
                type="checkbox"
                class="ck"
                checked={!!rule()?.enabled}
                tabindex={on() ? 0 : -1}
                aria-label={t('rss.rule_enable', { name })}
                title={t('rss.rule_enable', { name })}
                onChange={(e) => {
                  const el = e.currentTarget
                  props.onToggle(name, el.checked)
                  el.checked = !!rule()?.enabled
                }}
              />
              <button
                type="button"
                class="rs-rule-name"
                data-name={name}
                aria-current={on() ? 'true' : undefined}
                tabindex={on() || (!props.selected && name === props.names[0]) ? 0 : -1}
                title={name}
                onClick={() => props.onPick(name)}
              >
                <span class="tn">{name}</span>
                <Show when={on() && props.dirty}>
                  <span class="rs-dirty" title={t('rss.unsaved')}>
                    <span class="rs-sr">{t('rss.unsaved')}</span>
                  </span>
                </Show>
              </button>
              <button
                type="button"
                class="rs-more"
                tabindex="-1"
                aria-label={t('rss.item_menu')}
                onClick={(e) => {
                  e.stopPropagation()
                  props.onMenu(e, name)
                }}
              >
                <Icon name="more" size={14} />
              </button>
            </li>
          )
        }}
      </For>
    </ul>
  )
}
