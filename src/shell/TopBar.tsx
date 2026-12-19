import { For, Show, type JSX } from 'solid-js'
import { hrefFor, navigateGuarded, type RouteName } from '~/state/router'
import { Badge } from '~/ui/Feedback'
import { Icon, type IconName } from '~/ui/Icon'
import { BrandLogo } from './BrandLogo'

export interface TopBarItem {
  id: RouteName
  label: string
  /** Shown instead of the label on narrow screens. */
  icon: IconName
  path: string
  badge?: number
}

export function TopBar(props: { items: TopBarItem[]; active: RouteName | ''; children?: JSX.Element }) {
  const onClick = (e: MouseEvent, path: string) => {
    if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return
    e.preventDefault()
    void navigateGuarded(path)
  }
  return (
    <header class="topbar">
      <div class="topbar-logo">
        <BrandLogo />
        <span>qBittorrent</span>
      </div>
      <nav class="topbar-nav">
        <For each={props.items}>
          {(it) => (
            <a
              class="topbar-tab"
              classList={{ on: it.id === props.active }}
              href={hrefFor(it.path)}
              aria-current={it.id === props.active ? 'page' : undefined}
              onClick={(e) => onClick(e, it.path)}
            >
              <span class="topbar-ico" aria-hidden="true">
                <Icon name={it.icon} size={18} />
              </span>
              <span class="topbar-tab-label">{it.label}</span>
              <Show when={it.badge}>
                <Badge n={it.badge!} />
              </Show>
            </a>
          )}
        </For>
      </nav>
      <div class="topbar-sp" />
      {props.children}
    </header>
  )
}
