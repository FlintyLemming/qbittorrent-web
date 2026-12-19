import { createSignal, onCleanup, onMount, Show } from 'solid-js'
import { Portal } from 'solid-js/web'
import { t } from '~/i18n'
import { Icon } from '~/ui/Icon'
import { toast } from '~/ui/Toast'
import { dragMayAdd, extractLinks, torrentFiles } from './links'

/** Something modal is up (dialog, menu, drawer, full-screen details): it owns drops and pastes, not the page. */
const modalOpen = () => !!document.querySelector('.scrim, .sheet-scrim, .drawer-scrim, .menu, .tp-full')

const isTextField = (el: EventTarget | Element | null): boolean =>
  el instanceof Element && !!el.closest('input, textarea, select, [contenteditable]:not([contenteditable="false"])')

/**
 * Drop .torrent files (or a dragged link) anywhere on the page, or paste links outside a text field: the add dialog
 * opens with them. While files are dragged over the window a full-page hint says they will be added.
 */
export function DropPaste(props: { onFiles: (files: File[]) => void; onLinks: (urls: string) => void }) {
  const [over, setOver] = createSignal(false)
  // dragenter / dragleave fire for every element crossed: count them to know when the drag has left the window.
  let depth = 0
  // A dragleave can go missing (a drag cancelled with Esc, a drop taken and stopped by a zone of its own, Safari):
  // while a drag is over the window dragover keeps firing, so its silence also ends the hint.
  let watchdog: ReturnType<typeof setTimeout> | undefined
  const hide = () => {
    clearTimeout(watchdog)
    depth = 0
    setOver(false)
  }
  onCleanup(() => clearTimeout(watchdog))

  onMount(() => {
    const enter = (e: DragEvent) => {
      if (!dragMayAdd(e.dataTransfer?.types) || modalOpen()) return
      depth++
      setOver(true)
    }
    const overHandler = (e: DragEvent) => {
      // A drop zone of its own (the add dialog) has taken it.
      if (e.defaultPrevented || !dragMayAdd(e.dataTransfer?.types)) return
      // Taken either way: a file dropped where nothing takes it would make the browser leave the app to open it.
      e.preventDefault()
      const blocked = modalOpen()
      if (e.dataTransfer) e.dataTransfer.dropEffect = blocked ? 'none' : 'copy'
      if (blocked) return hide()
      if (!over()) setOver(true)
      clearTimeout(watchdog)
      watchdog = setTimeout(hide, 1000)
    }
    const leave = () => {
      depth = Math.max(0, depth - 1)
      if (!depth) hide()
    }
    const drop = (e: DragEvent) => {
      hide()
      if (e.defaultPrevented || !e.dataTransfer) return
      const hasFiles = e.dataTransfer.types.includes('Files')
      if (hasFiles) e.preventDefault()
      if (modalOpen()) return
      const files = torrentFiles(e.dataTransfer.files)
      const links = extractLinks(e.dataTransfer.getData('text/uri-list') || e.dataTransfer.getData('text/plain'))
      if (!files.length && !links.length) {
        // Files were dropped, none of them a torrent: say so rather than do nothing.
        if (hasFiles && e.dataTransfer.files.length) toast.info(t('torrents.drop_none'))
        return
      }
      e.preventDefault()
      if (files.length) props.onFiles(files)
      else props.onLinks(links.join('\n'))
    }
    const paste = (e: ClipboardEvent) => {
      if (e.defaultPrevented || modalOpen() || isTextField(e.target) || isTextField(document.activeElement)) return
      const data = e.clipboardData
      if (!data) return
      const files = torrentFiles(data.files)
      const links = extractLinks(data.getData('text/plain'))
      if (!files.length && !links.length) return
      e.preventDefault()
      if (files.length) props.onFiles(files)
      else props.onLinks(links.join('\n'))
    }
    window.addEventListener('dragenter', enter)
    window.addEventListener('dragover', overHandler)
    window.addEventListener('dragleave', leave)
    window.addEventListener('drop', drop)
    window.addEventListener('paste', paste)
    onCleanup(() => {
      window.removeEventListener('dragenter', enter)
      window.removeEventListener('dragover', overHandler)
      window.removeEventListener('dragleave', leave)
      window.removeEventListener('drop', drop)
      window.removeEventListener('paste', paste)
    })
  })

  return (
    <Show when={over()}>
      <Portal>
        <div class="tp-drop" aria-hidden="true">
          <div class="tp-drop-card">
            <Icon name="download" size={28} />
            <span>{t('torrents.drop')}</span>
          </div>
        </div>
      </Portal>
    </Show>
  )
}
