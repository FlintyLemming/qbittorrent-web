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
      /** Optional only for `info` rows, which cannot be chosen, and for an item with a `submenu`. */
      onSelect?: () => void
      /**
       * Items that open beside this one (one level deep: theirs are ignored): on hover, a click, → or Enter, and ← or
       * Escape goes back. A sheet has no room beside it: there the item opens them as a sheet of their own.
       */
      submenu?: MenuItem[]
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

/** The indexes of the items that can be chosen (not separators, info rows or disabled ones). */
const choosable = (items: readonly MenuItem[]): number[] =>
  items.flatMap((it, i) => ('separator' in it || it.disabled || it.info ? [] : [i]))

/** The next (or previous) of `idx` after `at`, wrapping; the first (or last) when `at` is none of them. */
function step(idx: readonly number[], at: number, dir: 1 | -1): number {
  if (!idx.length) return -1
  const k = idx.indexOf(at)
  return idx[k < 0 ? (dir > 0 ? 0 : idx.length - 1) : (k + dir + idx.length) % idx.length]!
}

/** How long the pointer may cross other items on its way into an open submenu before it closes (or another opens). */
const SUBMENU_GRACE_MS = 300

function MenuView(props: MenuOpts & { x: number; y: number; items: MenuItem[]; opener: HTMLElement | null }) {
  const uid = createUniqueId()
  const [pos, setPos] = createSignal({ x: props.x, y: props.y })
  const enabled = () => choosable(props.items)
  const [active, setActive] = createSignal(props.keyboard ? (enabled()[0] ?? -1) : -1)
  // Keys drive the highlight: it gets a ring the mouse's hover tint does not need.
  const [kbd, setKbd] = createSignal(!!props.keyboard)
  // The open submenu: the index of its item (-1 for none), its highlighted item, and whether the keys move in it.
  const [sub, setSub] = createSignal(-1)
  const [subActive, setSubActive] = createSignal(-1)
  const [inSub, setInSub] = createSignal(false)
  const entryAt = (items: readonly MenuItem[], i: number): Entry | undefined => {
    const it = items[i]
    return it && !('separator' in it) ? it : undefined
  }
  const subItems = (): MenuItem[] => entryAt(props.items, sub())?.submenu ?? []
  const rows: HTMLElement[] = []
  let el!: HTMLDivElement
  let scrim: HTMLDivElement | undefined

  let hoverTimer: ReturnType<typeof setTimeout> | undefined
  const cancelHover = () => {
    clearTimeout(hoverTimer)
    hoverTimer = undefined
  }
  const afterHover = (run: () => void) => {
    cancelHover()
    hoverTimer = setTimeout(run, SUBMENU_GRACE_MS)
  }
  onCleanup(cancelHover)

  /** Opens item i's submenu; `focus` (from the keyboard) moves the keys into it, its first item highlighted. */
  const openSub = (i: number, focus: boolean) => {
    cancelHover()
    setActive(i)
    setSub(i)
    setInSub(focus)
    setSubActive(focus ? (choosable(subItems())[0] ?? -1) : -1)
  }
  const closeSub = () => {
    cancelHover()
    setSub(-1)
    setSubActive(-1)
    setInSub(false)
  }

  const select = (it: Entry, i: number) => {
    if (it.disabled || it.info) return
    if (it.submenu) {
      if (!props.sheet) return openSub(i, true)
      const items = it.submenu
      closeMenu()
      openSheet(items, it.label)
      return
    }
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
    // The submenu sits inside the menu's element: scrolling either keeps the menu up.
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
    if (e.key !== 'Tab') setKbd(true)
    if (inSub()) {
      const idx = choosable(subItems())
      switch (e.key) {
        case 'ArrowDown': setSubActive(step(idx, subActive(), 1)); break
        case 'ArrowUp': setSubActive(step(idx, subActive(), -1)); break
        case 'Home': if (idx.length) setSubActive(idx[0]!); break
        case 'End': if (idx.length) setSubActive(idx[idx.length - 1]!); break
        case 'Enter':
        case ' ': {
          const it = entryAt(subItems(), subActive())
          if (it && !it.submenu) select(it, subActive())
          break
        }
        case 'ArrowLeft':
        case 'Escape': closeSub(); break
        case 'Tab': closeMenu(); return
        default: return
      }
    } else {
      const idx = enabled()
      switch (e.key) {
        case 'ArrowDown': closeSub(); setActive(step(idx, active(), 1)); break
        case 'ArrowUp': closeSub(); setActive(step(idx, active(), -1)); break
        case 'Home': closeSub(); if (idx.length) setActive(idx[0]!); break
        case 'End': closeSub(); if (idx.length) setActive(idx[idx.length - 1]!); break
        case 'ArrowRight': {
          const it = entryAt(props.items, active())
          if (it?.submenu && !it.disabled) select(it, active())
          break
        }
        case 'Enter':
        case ' ': {
          const it = entryAt(props.items, active())
          if (it) select(it, active())
          break
        }
        case 'Escape': closeMenu(); break
        case 'Tab': closeMenu(); return
        default: return
      }
    }
    e.preventDefault()
    e.stopPropagation()
  }

  /** The pointer on item i of the menu: it opens its submenu, or, after a grace, closes the open one. */
  const hoverItem = (i: number, it: Entry) => {
    setKbd(false)
    setInSub(false)
    setSubActive(-1)
    if (!it.disabled) setActive(i)
    if (i === sub()) return cancelHover()
    if (it.submenu && !it.disabled) {
      if (sub() < 0) openSub(i, false)
      else afterHover(() => openSub(i, false))
    } else if (sub() >= 0) afterHover(closeSub)
  }
  /** The pointer on item j of the open submenu: the keys follow it there. */
  const hoverSubItem = (j: number, it: Entry) => {
    cancelHover()
    setKbd(false)
    setActive(sub())
    setInSub(true)
    if (!it.disabled) setSubActive(j)
  }

  const itemId = (level: 0 | 1, i: number) => (level ? `${uid}-s${i}` : `${uid}-${i}`)

  const row = (items: () => MenuItem[], level: 0 | 1) => (
    <For each={items()}>
      {(it, i) =>
        'separator' in it ? (
          <div class="menu-sep" role="separator" />
        ) : it.info ? (
          <div
            id={itemId(level, i())}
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
            ref={(b) => {
              if (!level) rows[i()] = b
            }}
            type="button"
            tabindex="-1"
            id={itemId(level, i())}
            class="menu-item"
            classList={{
              active: level ? inSub() && subActive() === i() : active() === i(),
              open: !level && sub() === i(),
              danger: it.danger,
              disabled: it.disabled,
            }}
            role={it.checked === undefined ? 'menuitem' : it.radio ? 'menuitemradio' : 'menuitemcheckbox'}
            aria-checked={it.checked}
            aria-disabled={it.disabled ? 'true' : undefined}
            aria-haspopup={it.submenu ? 'menu' : undefined}
            aria-expanded={it.submenu && !props.sheet ? sub() === i() : undefined}
            aria-controls={it.submenu && sub() === i() ? `${uid}-sub` : undefined}
            onPointerEnter={(e) => {
              if (e.pointerType !== 'mouse') return
              if (level) hoverSubItem(i(), it)
              else hoverItem(i(), it)
            }}
            onClick={() => {
              // A click on an open submenu's item keeps it open (hovering opened it): the keys stay in the menu.
              if (it.submenu && !props.sheet) return it.disabled || sub() === i() ? undefined : openSub(i(), false)
              select(it, i())
            }}
          >
            <span class="menu-ico">
              <Show when={it.icon ?? (it.checked ? 'check' : undefined)}>{(n) => <Icon name={n()} size={14} />}</Show>
            </span>
            <span class="menu-label">{it.label}</span>
            <Show when={it.shortcut && !it.submenu}>
              <span class="menu-key">{it.shortcut}</span>
            </Show>
            <Show when={it.submenu}>
              <span class="menu-arrow" aria-hidden="true">
                <Icon name="chevron-right" size={12} />
              </span>
            </Show>
          </button>
        )
      }
    </For>
  )

  /** The open submenu, beside its item: right of the menu, or left of it when the screen ends first. */
  const SubMenu = (p: { index: number; label: string }) => {
    let subEl!: HTMLDivElement
    const [at, setAt] = createSignal<{ x: number; y: number } | null>(null)
    onMount(() => {
      const box = el.getBoundingClientRect()
      const r = rows[p.index]?.getBoundingClientRect() ?? box
      const w = subEl.offsetWidth
      const h = subEl.offsetHeight
      const vw = window.innerWidth
      const vh = window.innerHeight
      // Overlapping the menu's border by 2px; its first item level with the one that opened it (4px padding + 1px border).
      const right = box.right - 2
      const x = right + w <= vw - 4 ? right : box.left - w + 2
      setAt(clampMenuPosition(x, r.top - 5, w, h, vw, vh))
    })
    return (
      <div
        ref={subEl}
        id={`${uid}-sub`}
        class="menu menu-sub"
        role="menu"
        aria-label={p.label}
        style={{ left: `${at()?.x ?? 0}px`, top: `${at()?.y ?? 0}px`, visibility: at() ? undefined : 'hidden' }}
        onPointerEnter={(e) => {
          if (e.pointerType !== 'mouse') return
          cancelHover()
          setActive(p.index)
        }}
      >
        {row(subItems, 1)}
      </div>
    )
  }

  const menu = (
    <div
      ref={el}
      class="menu"
      classList={{ sheet: !!props.sheet, kbd: kbd() }}
      role="menu"
      aria-label={props.label}
      aria-activedescendant={
        inSub() && subActive() >= 0 ? itemId(1, subActive()) : active() >= 0 ? itemId(0, active()) : undefined
      }
      tabindex="-1"
      style={props.sheet ? undefined : { left: `${pos().x}px`, top: `${pos().y}px` }}
      onKeyDown={onKeyDown}
      onScroll={(e) => {
        if (e.target === el) closeSub() // the submenu would stay where its item was
      }}
      onContextMenu={(e) => e.preventDefault()}
    >
      {row(() => props.items, 0)}
      <Show when={props.sheet ? undefined : entryAt(props.items, sub())} keyed>
        {(parent) => <SubMenu index={sub()} label={parent.label} />}
      </Show>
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
