import { onCleanup, onMount, type ParentProps } from 'solid-js'
import { Portal } from 'solid-js/web'
import { t } from '~/i18n'
import { IconButton } from './Button'
import { cycleTab } from './focus'
import { fenceTaps } from './tapfence'

/**
 * A modal panel at the left edge (narrow screens, spec §15). It appears at once: no slide, no fade (spec §6.3).
 * Focus moves in and Tab stays inside; Esc, the scrim and × close it, and focus goes back to the opener.
 */
export function Drawer(props: ParentProps<{ label: string; onClose: () => void }>) {
  const opener = document.activeElement as HTMLElement | null
  let box!: HTMLDivElement
  onMount(() => {
    fenceTaps() // a double tap's second tap would land in the drawer
    const dismiss = () => props.onClose()
    window.addEventListener('popstate', dismiss)
    onCleanup(() => window.removeEventListener('popstate', dismiss))
    box.focus({ preventScroll: true })
  })
  onCleanup(() => {
    fenceTaps() // ... or, once a folder in it is picked, on the list
    opener?.focus?.({ preventScroll: true })
  })

  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === 'Escape') {
      e.preventDefault()
      e.stopPropagation() // events in a Portal also reach the page around the drawer's owner
      props.onClose()
    } else if (e.key === 'Tab') cycleTab(e, box)
  }

  return (
    <Portal>
      <div
        class="drawer-scrim"
        // Pressing the scrim keeps the focus inside; the click (not the press) closes, so the tap never reaches the page.
        onMouseDown={(e) => e.target === e.currentTarget && e.preventDefault()}
        onClick={(e) => e.target === e.currentTarget && props.onClose()}
      >
        <div ref={box} class="drawer" role="dialog" aria-modal="true" aria-label={props.label} tabindex="-1" onKeyDown={onKeyDown}>
          <div class="drawer-head">
            <span>{props.label}</span>
            <IconButton icon="close" variant="ghost" label={t('common.close')} onClick={() => props.onClose()} />
          </div>
          <div class="drawer-body">{props.children}</div>
        </div>
      </div>
    </Portal>
  )
}
