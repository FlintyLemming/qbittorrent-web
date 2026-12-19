import { Show } from 'solid-js'
import { t } from '~/i18n'
import { narrow } from '~/state/viewport'
import { Button, IconButton } from '~/ui/Button'
import { Select, TextInput } from '~/ui/Field'
import { openMenuFrom, openSheet, type MenuItem } from '~/ui/Menu'
import { SearchBox } from '~/ui/SearchBox'
import { NO_RANGE, rangeActive, SIZE_UNITS, validAmount, type RangeFilter, type SizeUnit } from './results'
import { filtersOpen, filterText, range, setFiltersOpen, setFilterText, setRange } from './ui'

const UNIT_OPTIONS = SIZE_UNITS.map((u) => ({ value: u, label: u }))
const asUnit = (v: string): SizeUnit => (SIZE_UNITS as readonly string[]).includes(v) ? (v as SizeUnit) : 'MiB'
// Toolbar buttons leave the focus on the table, so its keys keep working after a click (as in openlist-web).
const keepFocus = (e: MouseEvent) => e.preventDefault()

/** The results' toolbar: actions on the selection, the name filter and the switch for the size / seeders row. */
export function ResultsBar(props: {
  count: number
  canDownload: boolean
  canOpen: boolean
  onDownload: () => void
  onOpen: () => void
  copyItems: () => MenuItem[]
  menuItems: () => MenuItem[]
}) {
  const filtered = () => rangeActive(range())
  return (
    <div class="bar2 sr-rbar" role="toolbar" aria-label={t('search.results_bar')}>
      <Button icon="download" disabled={!props.canDownload} onMouseDown={keepFocus} onClick={() => props.onDownload()}>
        {t('search.download')}
      </Button>
      <Show
        when={!narrow()}
        fallback={
          <IconButton
            icon="more"
            label={t('common.more')}
            aria-haspopup="menu"
            disabled={props.count === 0}
            onClick={(e) => openSheet(props.menuItems(), t('common.more'), e.currentTarget)}
          />
        }
      >
        <Button icon="external" disabled={!props.canOpen} onMouseDown={keepFocus} onClick={() => props.onOpen()}>
          {t('search.open_descr')}
        </Button>
        <Button icon="copy" caret aria-haspopup="menu" disabled={props.count === 0} onMouseDown={keepFocus} onClick={(e) => openMenuFrom(e, props.copyItems())}>
          {t('common.copy')}
        </Button>
      </Show>
      <span class="sp" />
      <SearchBox class="sr-fq" value={filterText()} onInput={setFilterText} placeholder={t('search.filter_results')} />
      <IconButton
        icon="filter"
        class={filtered() ? 'sr-on' : undefined}
        label={filtered() ? t('search.more_filters_on') : t('search.more_filters')}
        aria-pressed={filtersOpen()}
        onClick={() => setFiltersOpen(!filtersOpen())}
      />
    </div>
  )
}

function Amount(props: { value: string; label: string; placeholder?: string; onInput: (v: string) => void }) {
  return (
    <TextInput
      class="sr-num"
      inputmode="decimal"
      autocomplete="off"
      value={props.value}
      placeholder={props.placeholder}
      aria-label={props.label}
      aria-invalid={validAmount(props.value) ? undefined : 'true'}
      title={validAmount(props.value) ? undefined : t('search.bad_number')}
      onInput={props.onInput}
    />
  )
}

/** Size range and minimum seeders (qBittorrent's result filters), applied as typed. */
export function FilterRow() {
  const set = (patch: Partial<RangeFilter>) => setRange({ ...range(), ...patch })
  return (
    <div class="sr-filter" role="group" aria-label={t('search.more_filters')}>
      <span class="sr-fl">{t('search.size')}</span>
      <span class="sr-fgrp">
        <Amount value={range().minSize} label={t('search.min_size')} placeholder={t('search.min')} onInput={(v) => set({ minSize: v })} />
        <Select aria-label={t('search.min_unit')} value={range().minUnit} options={UNIT_OPTIONS} onChange={(v) => set({ minUnit: asUnit(v) })} />
        <span class="sr-dash" aria-hidden="true">
          –
        </span>
        <Amount value={range().maxSize} label={t('search.max_size')} placeholder={t('search.max')} onInput={(v) => set({ maxSize: v })} />
        <Select aria-label={t('search.max_unit')} value={range().maxUnit} options={UNIT_OPTIONS} onChange={(v) => set({ maxUnit: asUnit(v) })} />
      </span>
      <span class="sr-fgrp">
        <span class="sr-fl">{t('search.min_seeds')}</span>
        <Amount value={range().minSeeds} label={t('search.min_seeds_aria')} placeholder="0" onInput={(v) => set({ minSeeds: v })} />
      </span>
      <Show when={range().minSize || range().maxSize || range().minSeeds}>
        <Button variant="ghost" icon="close" onClick={() => setRange({ ...NO_RANGE, minUnit: range().minUnit, maxUnit: range().maxUnit })}>
          {t('common.reset')}
        </Button>
      </Show>
    </div>
  )
}

/** Clears every result filter, the name text included (the empty table's button). */
export function clearFilters(): void {
  setFilterText('')
  setRange({ ...NO_RANGE, minUnit: range().minUnit, maxUnit: range().maxUnit })
}
