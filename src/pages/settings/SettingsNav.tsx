import { createMemo, For, Show } from 'solid-js'
import { hrefFor, navigate } from '~/state/router'
import { Select } from '~/ui/Field'
import { Icon, SvgIcon, type IconName } from '~/ui/Icon'
import { GROUP_IDS, isGroup, type GroupId } from './groups'
import { st } from './strings'

/** Sliders: 行为 has no icon of its own in the shared set. */
const SLIDERS =
  '<path d="M2.5 4.5h11M2.5 8h11M2.5 11.5h11"/>' +
  '<g fill="currentColor" stroke="none"><circle cx="5.5" cy="4.5" r="1.7"/><circle cx="10.5" cy="8" r="1.7"/><circle cx="7" cy="11.5" r="1.7"/></g>'

const ICON: Record<Exclude<GroupId, 'behavior'>, IconName> = {
  downloads: 'download',
  connection: 'plug',
  speed: 'gauge',
  bittorrent: 'magnet',
  rss: 'rss',
  webui: 'globe',
  advanced: 'gear',
}

function GroupIcon(props: { group: GroupId }) {
  return (
    <Show when={props.group !== 'behavior'} fallback={<SvgIcon svg={SLIDERS} size={14} />}>
      <Icon name={ICON[props.group as Exclude<GroupId, 'behavior'>]} size={14} />
    </Show>
  )
}

/** Groups switch without asking: unsaved edits stay in the form until saved or discarded. */
const go = (g: GroupId) => navigate(`/settings/${g}`)

/** The side list of groups (wide screens), with a dot on the groups holding unsaved changes. */
export function SettingsSide(props: { group: GroupId; dirty: ReadonlySet<GroupId> }) {
  const onClick = (e: MouseEvent, g: GroupId) => {
    if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return
    e.preventDefault()
    go(g)
  }
  return (
    <nav class="side mg-side st-side" aria-label={st('nav')}>
      <For each={GROUP_IDS}>
        {(g) => (
          <a
            class="ti"
            classList={{ on: g === props.group }}
            href={hrefFor(`/settings/${g}`)}
            aria-current={g === props.group ? 'page' : undefined}
            onClick={(e) => onClick(e, g)}
          >
            <GroupIcon group={g} />
            <span class="tn">{st(`g.${g}`)}</span>
            <Show when={props.dirty.has(g)}>
              <span class="st-dot" role="img" aria-label={st('changed')} title={st('changed')} />
            </Show>
          </a>
        )}
      </For>
    </nav>
  )
}

/** The phone's stand-in for the side list: a select bar above the form. */
export function SettingsNavSelect(props: { group: GroupId; dirty: ReadonlySet<GroupId> }) {
  const options = createMemo(() =>
    GROUP_IDS.map((g) => ({ value: g, label: st(`g.${g}`) + (props.dirty.has(g) ? ' •' : '') })),
  )
  return (
    <div class="mg-nav-mobile">
      <Select aria-label={st('nav')} value={props.group} options={options()} onChange={(v) => isGroup(v) && go(v)} />
    </div>
  )
}
