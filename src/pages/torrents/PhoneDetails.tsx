import { onCleanup, onMount } from 'solid-js'
import { Portal } from 'solid-js/web'
import { t } from '~/i18n'
import { IconButton } from '~/ui/Button'
import { cycleTab, returnFocus } from '~/ui/focus'
import { fenceTaps } from '~/ui/tapfence'
import { tor } from './cells'
import { DetailsPanel } from './details/DetailsPanel'

/**
 * A phone's details: the whole screen, like the Drawer (it appears at once, Tab stays inside, Esc / × / Back close it
 * and focus goes back to the opener), with the torrent's name as its title.
 */
export function PhoneDetails(props: { hash: string; onClose: () => void }) {
  const opener = document.activeElement
  let box!: HTMLDivElement
  onMount(() => {
    fenceTaps() // a double tap's second tap would land on the panel
    const dismiss = () => props.onClose()
    window.addEventListener('popstate', dismiss)
    onCleanup(() => window.removeEventListener('popstate', dismiss))
    box.focus({ preventScroll: true })
  })
  onCleanup(() => {
    fenceTaps()
    returnFocus(opener)
  })
  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === 'Escape') {
      e.preventDefault()
      e.stopPropagation()
      props.onClose()
    } else if (e.key === 'Tab') cycleTab(e, box)
  }
  return (
    <Portal>
      <div ref={box} class="tp-full" role="dialog" aria-modal="true" aria-label={tor(props.hash)?.name ?? t('torrents.details')} tabindex="-1" onKeyDown={onKeyDown}>
        <div class="tp-full-head">
          <span class="tp-full-title">{tor(props.hash)?.name ?? t('torrents.details')}</span>
          <IconButton icon="close" variant="ghost" label={t('common.close')} onClick={() => props.onClose()} />
        </div>
        <div class="tp-full-body">
          <DetailsPanel hash={props.hash} onClose={() => props.onClose()} />
        </div>
      </div>
    </Portal>
  )
}
