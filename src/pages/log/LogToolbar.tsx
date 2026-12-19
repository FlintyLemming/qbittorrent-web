import { Show, type JSX } from 'solid-js'
import { t } from '~/i18n'
import { narrow } from '~/state/viewport'
import { Button, IconButton } from '~/ui/Button'
import { openSheet } from '~/ui/Menu'
import { SearchBox } from '~/ui/SearchBox'

export interface LogToolbarProps {
  canCopy: boolean
  canCopyAll: boolean
  canClear: boolean
  /** Following the newest row right now (on, and not paused by a scroll up). */
  following: boolean
  text: string
  placeholder: string
  /** Extra filter controls (the level chips). */
  filters?: JSX.Element
  onText: (v: string) => void
  onCopy: () => void
  onCopyAll: () => void
  onClear: () => void
  onFollow: () => void
  onRefresh: () => void
}

/** Toolbar buttons leave focus where it was (the table), so its keys keep working after a click. */
const keepFocus = (e: MouseEvent) => e.preventDefault()

/**
 * The log's toolbar, laid out like openlist-web's transfer toolbar: actions on the left, filters and refresh on the right.
 * A phone keeps the filter field, the follow toggle and a ⋯ sheet on one line, the level chips on the next.
 */
export function LogToolbar(props: LogToolbarProps) {
  const search = () => <SearchBox class="lg-search" value={props.text} placeholder={props.placeholder} onInput={props.onText} />

  const openMore = (e: MouseEvent) =>
    openSheet(
      [
        { id: 'copy_all', label: t('log.copy_all'), icon: 'copy', disabled: !props.canCopyAll, onSelect: props.onCopyAll },
        { id: 'clear', label: t('log.clear'), icon: 'broom', disabled: !props.canClear, onSelect: props.onClear },
        { separator: true },
        { id: 'refresh', label: t('common.refresh'), icon: 'refresh', onSelect: props.onRefresh },
      ],
      t('common.more'),
      e.currentTarget as HTMLElement,
    )

  return (
    <div class="bar2 lg-bar" role="toolbar" aria-label={t('log.toolbar')}>
      <Show
        when={!narrow()}
        fallback={
          <>
            {search()}
            <IconButton
              icon="bottom"
              label={t('log.follow')}
              aria-pressed={props.following}
              onMouseDown={keepFocus}
              onClick={() => props.onFollow()}
            />
            <IconButton icon="more" label={t('common.more')} aria-haspopup="menu" onMouseDown={keepFocus} onClick={openMore} />
            {props.filters}
          </>
        }
      >
        <Button icon="copy" title={t('common.copy')} disabled={!props.canCopy} onMouseDown={keepFocus} onClick={() => props.onCopy()}>
          {t('common.copy')}
        </Button>
        <Button icon="broom" title={t('log.clear')} disabled={!props.canClear} onMouseDown={keepFocus} onClick={() => props.onClear()}>
          {t('log.clear')}
        </Button>
        <span class="vsep" />
        <Button
          icon="bottom"
          aria-pressed={props.following}
          title={t('log.follow_hint')}
          onMouseDown={keepFocus}
          onClick={() => props.onFollow()}
        >
          {t('log.follow')}
        </Button>
        <span class="sp" />
        {props.filters}
        {search()}
        <IconButton icon="refresh" label={t('common.refresh')} onMouseDown={keepFocus} onClick={() => props.onRefresh()} />
      </Show>
    </div>
  )
}
