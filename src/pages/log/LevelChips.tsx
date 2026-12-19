import { For } from 'solid-js'
import { locale, t } from '~/i18n'
import { levelLabel } from './Badges'
import { LEVELS, type LevelCounts } from './filter'

/**
 * The level filter: the segmented look of openlist-web's task filter, but each level is a toggle of its own (any set of
 * them can show, as in qBittorrent's log). Filtering happens on the rows already held, so a click never refetches.
 */
export function LevelChips(props: { mask: number; counts: LevelCounts; onChange: (mask: number) => void }) {
  return (
    <div class="seg lg-levels" role="group" aria-label={t('log.levels')}>
      <For each={LEVELS}>
        {(lv) => (
          <button
            type="button"
            class={`seg-item ${lv.key}`}
            classList={{ on: (props.mask & lv.type) !== 0 }}
            aria-pressed={(props.mask & lv.type) !== 0}
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => props.onChange(props.mask ^ lv.type)}
          >
            <i class="lg-dot" aria-hidden="true" />
            {levelLabel(lv.key)}
            <span class="n">{props.counts[lv.key].toLocaleString(locale())}</span>
          </button>
        )}
      </For>
    </div>
  )
}
