import { createSignal, createUniqueId, For, onCleanup, onMount, Show } from 'solid-js'
import { render } from 'solid-js/web'
import { clampMenuPosition } from '~/lib/menu-position'
import { narrow } from '~/state/viewport'
import { Icon, type IconName } from './Icon'
import { fenceTaps, swallowClick, tapFenced } from './tapfence'

export type MenuItem =
  | {
      id: string
      label: string
      icon?: IconName
      shortcut?: string
      disabled?: boolean
      /** Read-only multi-line info row (e.g. full task name or error in a bottom sheet). */
      info?: boolean
      danger?: boolean
      /** An option that is on or off (menuitemcheckbox), or one of a set when `radio` (menuitemradio); on shows a check. */
      checked?: boolean
      radio?: boolean
      /** Optional only for `info` rows, which cannot be chosen. */
      onSelect?: () => void
    }
  | { separator: true }

type Entry = Exclude<MenuItem, { separator: true }>

let current: { dispose: () => void; host: HTMLElement } | null = null

export function closeMenu(): void {
  const c = current
  current = null
  if (!c) return
  c.dispose()
  c.host.remove()
  fenceTaps() // a second tap would land on what the menu covered
}

type MenuOpts = {
  sheet?: boolean
  label?: string
  /** The button that opened it: its aria-expanded follows the menu, and pressing it again only closes the menu. */
  trigger?: HTMLElement
  /** Opened from the keyboard: the first item starts highlighted, as after ↓. */
  keyboard?: boolean
}

function MenuView(props: MenuOpts & { x: number; y: number; items: MenuItem[]; opener: HTMLElement | null }) {
  const uid = createUniqueId()
  const [pos, setPos] = createSignal({ x: props.x, y: props.y })
  const enabled = () => props.items.flatMap((it, i) => ('separator' in it || it.disabled || it.info ? [] : [i]))
  const [active, setActive] = createSignal(props.keyboard ? (enabled()[0] ?? -1) : -1)
  // Keys drive the highlight: it gets a ring the mouse's hover tint does not need.
  const [kbd, setKbd] = createSignal(!!props.keyboard)
  let el!: HTMLDivElement
  let scrim: HTMLDivElement | undefined

  const move = (dir: 1 | -1) => {
    const idx = enabled()
    if (!idx.length) return
    const at = idx.indexOf(active())
    const next = at < 0 ? (dir > 0 ? 0 : idx.length - 1) : (at + dir + idx.length) % idx.length
    setActive(idx[next]!)
  }
  const select = (it: Entry) => {
    if (it.disabled || it.info) return
    closeMenu()
    it.onSelect?.()
  }

  onMount(() => {
    fenceTaps() // a second tap would land on an item of the menu (a sheet comes up right under the finger)
    if (!props.sheet) setPos(clampMenuPosition(props.x, props.y, el.offsetWidth, el.offsetHeight, window.innerWidth, window.innerHeight))
    el.focus({ preventScroll: true })
    const trigger = props.trigger
    trigger?.setAttribute('aria-expanded', 'true')
    onCleanup(() => trigger?.removeAttribute('aria-expanded'))
    // A sheet's scrim counts as inside: closing on its press would let the tap's click land on the page underneath.
    // A press on the menu's own button only closes it: its click would open the menu again.
    // On touch the finger that dismisses a menu only dismisses it (a tap opens what it lands on), and a double tap's second
    // press (on the button that opened it, say) leaves the menu up.
    const outside = (e: Event) => {
      if ((scrim ?? el).contains(e.target as Node)) return
      if (tapFenced((e as PointerEvent).clientX, (e as PointerEvent).clientY)) return
      closeMenu()
      if ((e as PointerEvent).pointerType === 'touch' || trigger?.contains(e.target as Node)) swallowClick()
    }
    const scroll = (e: Event) => {
      if (!el.contains(e.target as Node)) closeMenu()
    }
    const startW = window.innerWidth
    const onResize = () => {
      if (window.innerWidth !== startW) closeMenu()
    }
    document.addEventListener('pointerdown', outside, true)
    document.addEventListener('scroll', scroll, true)
    window.addEventListener('blur', closeMenu)
    window.addEventListener('resize', onResize)
    window.addEventListener('popstate', closeMenu) // Back / Forward: the items were made for the page being left
    onCleanup(() => {
      document.removeEventListener('pointerdown', outside, true)
      document.removeEventListener('scroll', scroll, true)
      window.removeEventListener('blur', closeMenu)
      window.removeEventListener('resize', onResize)
      window.removeEventListener('popstate', closeMenu)
      props.opener?.focus?.({ preventScroll: true })
    })
  })

  const onKeyDown = (e: KeyboardEvent) => {
    const idx = enabled()
    if (e.key !== 'Tab') setKbd(true)
    switch (e.key) {
      case 'ArrowDown': move(1); break
      case 'ArrowUp': move(-1); break
      case 'Home': if (idx.length) setActive(idx[0]!); break
      case 'End': if (idx.length) setActive(idx[idx.length - 1]!); break
      case 'Enter':
      case ' ': {
        const it = props.items[active()]
        if (it && !('separator' in it)) select(it)
        break
      }
      case 'Escape': closeMenu(); break
      case 'Tab': closeMenu(); return
      default: return
    }
    e.preventDefault()
    e.stopPropagation()
  }

  const menu = (
    <div
      ref={el}
      class="menu"
      classList={{ sheet: !!props.sheet, kbd: kbd() }}
      role="menu"
      aria-label={props.label}
      aria-activedescendant={active() >= 0 ? `${uid}-${active()}` : undefined}
      tabindex="-1"
      style={props.sheet ? undefined : { left: `${pos().x}px`, top: `${pos().y}px` }}
      onKeyDown={onKeyDown}
      onContextMenu={(e) => e.preventDefault()}
    >
      <For each={props.items}>
        {(it, i) =>
          'separator' in it ? (
            <div class="menu-sep" role="separator" />
          ) : it.info ? (
            <div
              id={`${uid}-${i()}`}
              class="menu-item menu-info"
              classList={{ danger: it.danger }}
              role="menuitem"
              aria-disabled="true"
            >
              <Show when={it.icon}>
                {(n) => (
                  <span class="menu-ico">
                    <Icon name={n()} size={14} />
                  </span>
                )}
              </Show>
              <span class="menu-label">{it.label}</span>
            </div>
          ) : (
            <button
              type="button"
              tabindex="-1"
              id={`${uid}-${i()}`}
              class="menu-item"
              classList={{ active: active() === i(), danger: it.danger, disabled: it.disabled }}
              role={it.checked === undefined ? 'menuitem' : it.radio ? 'menuitemradio' : 'menuitemcheckbox'}
              aria-checked={it.checked}
              aria-disabled={it.disabled ? 'true' : undefined}
              onPointerEnter={(e) => {
                if (e.pointerType !== 'mouse' || it.disabled) return
                setKbd(false)
                setActive(i())
              }}
              onClick={() => select(it)}
            >
              <span class="menu-ico">
                <Show when={it.icon ?? (it.checked ? 'check' : undefined)}>{(n) => <Icon name={n()} size={14} />}</Show>
              </span>
              <span class="menu-label">{it.label}</span>
              <Show when={it.shortcut}>
                <span class="menu-key">{it.shortcut}</span>
              </Show>
            </button>
          )
        }
      </For>
    </div>
  )
  if (!props.sheet) return menu
  return (
    <div
      ref={scrim}
      class="sheet-scrim"
      onMouseDown={(e) => e.target === e.currentTarget && e.preventDefault()}
      onClick={(e) => e.target === e.currentTarget && closeMenu()}
      onContextMenu={(e) => e.preventDefault()}
    >
      {menu}
    </div>
  )
}

/** Opens a context/dropdown menu at a point, or below a DOMRect anchor; `sheet` shows it as a bottom sheet instead. */
export function openMenu(anchor: { x: number; y: number } | DOMRect, items: MenuItem[], o: MenuOpts = {}): void {
  closeMenu()
  const x = 'left' in anchor ? anchor.left : anchor.x
  const y = 'bottom' in anchor ? anchor.bottom : anchor.y
  const host = document.createElement('div')
  document.body.append(host)
  const opener = document.activeElement as HTMLElement | null
  const dispose = render(() => <MenuView {...o} x={x} y={y} items={items} opener={opener} />, host)
  current = { dispose, host }
}

/**
 * A dropdown under the button that was clicked (a menu button: give it aria-haspopup="menu"). Enter or Space on it (a
 * click with no pointer count) opens it with the first item highlighted.
 */
export function openMenuFrom(e: MouseEvent, items: MenuItem[]): void {
  const trigger = e.currentTarget as HTMLElement
  if (narrow()) {
    const label = trigger.getAttribute('aria-label') || trigger.textContent?.trim() || undefined
    openSheet(items, label, trigger)
    return
  }
  openMenu(trigger.getBoundingClientRect(), items, { trigger, keyboard: e.detail === 0 })
}

/** The same menu, full width at the bottom over a scrim (narrow and touch screens, spec §8.4, §15). It appears at once. */
export const openSheet = (items: MenuItem[], label?: string, trigger?: HTMLElement): void =>
  openMenu({ x: 0, y: 0 }, items, { sheet: true, label, trigger })

/**
 * The one way to open a context menu, so every list behaves alike: a bottom sheet on phones and for touch (a long
 * press), a menu at the pointer otherwise, and at `at` with the first item highlighted when it came from the keyboard
 * (the Menu key, Shift+F10). `label` names the sheet for screen readers (the item's name).
 */
export function openContextMenu(
  e: MouseEvent | KeyboardEvent,
  items: MenuItem[],
  o: { label?: string; at?: { x: number; y: number } } = {},
): void {
  if (items.length === 0) return
  e.preventDefault()
  const touch = 'pointerType' in e && (e as PointerEvent).pointerType === 'touch'
  if (narrow() || touch) return openSheet(items, o.label)
  if (e instanceof KeyboardEvent || o.at) {
    const target = e.target as HTMLElement | null
    // A grid keeps the focus itself and marks its cursor row: anchor there, not under the whole grid.
    const anchor = target?.matches?.('[role=grid]') ? (target.querySelector<HTMLElement>('.ft-row.cur') ?? target) : target
    const r = anchor?.getBoundingClientRect?.()
    const at = o.at ?? (r ? { x: r.left + 16, y: r.bottom } : { x: 16, y: 16 })
    return openMenu(at, items, { keyboard: true, label: o.label })
  }
  openMenu({ x: e.clientX, y: e.clientY }, items, { label: o.label })
}
