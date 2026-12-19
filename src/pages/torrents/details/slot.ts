import { createSignal, onCleanup, type Accessor, type JSX } from 'solid-js'

/**
 * Where the open tab puts its buttons: the panel's header row, beside the tab strip (one row saves the panel's height).
 * The tab builds them in its own scope, so they live and go with it.
 */
export interface ActionSlot {
  /** Shows `el` until the calling scope is disposed. */
  use(el: JSX.Element): void
}

export function createActionSlot(): [Accessor<JSX.Element>, ActionSlot] {
  const [cur, setCur] = createSignal<{ el: JSX.Element } | null>(null)
  const slot: ActionSlot = {
    use(el) {
      const box = { el }
      setCur(box)
      // The next tab may have put its own buttons in already: only take back our own.
      onCleanup(() => setCur((c) => (c === box ? null : c)))
    },
  }
  return [() => cur()?.el, slot]
}

/** What every tab gets from the panel. */
export interface TabProps {
  hash: string
  slot: ActionSlot
}
