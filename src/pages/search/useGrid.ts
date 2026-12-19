import { createEffect, createMemo, createSignal, on, type Accessor } from 'solid-js'
import { emptySel, pointerAction, reduceSel, type Sel, type SelAction } from '~/lib/selection'
import type { VirtualListApi } from '~/ui/VirtualList'
import { isMenuKey, keyAction } from './grid'

export interface MenuAt {
  x: number
  y: number
}

const HEAD_H = 28

/**
 * Selection, keyboard and context-menu wiring for a DataTable whose rows are identified by key (`order` is the shown
 * order). Rows that leave `order` (filtered out, removed) leave the selection too.
 */
export function createGrid(o: {
  order: Accessor<readonly string[]>
  rowHeight: Accessor<number>
  /** Opens the targets' context menu (ui/Menu openContextMenu): from a right-click, or from the keyboard at `at`. */
  openMenu: (e: MouseEvent | KeyboardEvent, at?: MenuAt) => void
}) {
  const [sel, setSel] = createSignal<Sel>(emptySel)
  const [kbd, setKbd] = createSignal(false)
  let wrap: HTMLDivElement | undefined
  let list: VirtualListApi | undefined

  // Results arrive every second: only a real change is set, so the rows' selected marks are not all re-run each time.
  createEffect(
    on(
      o.order,
      (now, prev) =>
        setSel((s) => {
          const p = reduceSel(s, { t: 'prune', prev }, now)
          return p.selected.size === s.selected.size && p.cursor === s.cursor && p.anchor === s.anchor ? s : p
        }),
      { defer: true },
    ),
  )

  const apply = (a: SelAction) => setSel((s) => reduceSel(s, a, o.order()))
  const selectedKeys = createMemo(() => {
    const s = sel().selected
    return s.size ? o.order().filter((k) => s.has(k)) : []
  })
  /** What an action applies to: the selection, else the cursor row. */
  const targetKeys = (): string[] => {
    const keys = selectedKeys()
    if (keys.length) return keys
    const c = sel().cursor
    return c !== null && o.order().includes(c) ? [c] : []
  }

  const rowEl = (key: string) => [...(wrap?.querySelectorAll<HTMLElement>('.ft-row') ?? [])].find((el) => el.dataset.key === key)
  const reveal = () => {
    const c = sel().cursor
    const i = c === null ? -1 : o.order().indexOf(c)
    if (i >= 0) list?.scrollToIndex(i)
  }
  const page = () => {
    const h = wrap?.clientHeight ?? 0
    return h > 0 ? Math.max(1, Math.floor((h - HEAD_H) / o.rowHeight()) - 1) : 10
  }

  const menuAnchor = (): MenuAt => {
    const c = sel().cursor
    const el = c === null ? undefined : rowEl(c)
    const r = (el ?? wrap)?.getBoundingClientRect()
    if (!r) return { x: 0, y: 0 }
    return el ? { x: r.left + Math.min(40, r.width / 2), y: r.bottom } : { x: r.left + 8, y: r.top + HEAD_H }
  }

  return {
    sel,
    kbd,
    apply,
    selectedKeys,
    targetKeys,
    setWrap: (el: HTMLDivElement) => (wrap = el),
    setList: (api: VirtualListApi) => (list = api),
    focus: () => wrap?.querySelector<HTMLElement>('.ft')?.focus({ preventScroll: true }),
    gridClass: (base: string) => [base, kbd() ? 'kbd' : '', sel().cursor !== null ? 'has-cur' : ''].filter(Boolean).join(' '),
    /** `more` handles the table's own keys first (Enter, Delete, Ctrl+C) and says whether it took the key. */
    onKeyDown(e: KeyboardEvent, more?: (e: KeyboardEvent) => boolean) {
      if ((e.target as Element).closest?.('input, button, a, select, textarea')) return // a switch or link in a row
      if (more?.(e)) {
        e.preventDefault()
        setKbd(true)
        return
      }
      if (isMenuKey(e)) {
        e.preventDefault()
        setKbd(true)
        const c = sel().cursor
        if (c !== null && !sel().selected.has(c)) apply({ t: 'click', name: c })
        if (targetKeys().length) o.openMenu(e, menuAnchor())
        return
      }
      const a = keyAction(e, page())
      if (!a || (a.t === 'clear' && sel().selected.size === 0)) return // a free Escape goes on to whoever wants it
      e.preventDefault()
      setKbd(true)
      apply(a)
      if (a.t !== 'all' && a.t !== 'clear') reveal()
    },
    onRowMouseDown(e: MouseEvent) {
      setKbd(false)
      if (e.shiftKey) e.preventDefault() // no text selection on Shift+click
    },
    onRowClick(e: MouseEvent, key: string) {
      apply(pointerAction(e, key))
    },
    onRowContextMenu(e: MouseEvent, key: string) {
      e.preventDefault()
      if (!sel().selected.has(key)) apply({ t: 'click', name: key })
      o.openMenu(e)
    },
  }
}

export type Grid = ReturnType<typeof createGrid>
