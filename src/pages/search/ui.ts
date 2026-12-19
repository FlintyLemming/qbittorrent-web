/**
 * Page state that outlives the page (module level): what is typed in the search box, the last start error, the result
 * filters, and the persisted choices (plugin, category, sorts, column widths, filter row open).
 */
import { createSignal } from 'solid-js'
import { persisted } from '~/state/persist'
import type { SortState } from '~/ui/DataTable'
import { DEFAULT_PLUGIN_SORT, PLUGIN_COLS } from './options'
import { DEFAULT_SORT, isRangeFilter, isSort, isWidths, NO_RANGE, RESULT_COLS, type RangeFilter } from './results'

export const [draft, setDraft] = createSignal('')
/** Why the last 搜索 failed (shown above the tabs until dismissed or the next search). */
export const [startError, setStartError] = createSignal<unknown>(null)
/** Words a result's name must contain (not persisted: it belongs to the searches of this visit). */
export const [filterText, setFilterText] = createSignal('')

export const [range, setRange] = persisted<RangeFilter>('search.range', NO_RANGE, isRangeFilter)
export const [filtersOpen, setFiltersOpen] = persisted<boolean>('search.filtersOpen', false)
export const [pluginChoice, setPluginChoice] = persisted<string>('search.plugin', 'enabled', (v) => v.length > 0)
export const [categoryChoice, setCategoryChoice] = persisted<string>('search.category', 'all', (v) => v.length > 0)
export const [resultSort, setResultSort] = persisted<SortState>('search.results.sort', DEFAULT_SORT, isSort(RESULT_COLS), 'search.sort')
export const [resultWidths, setResultWidths] = persisted<Record<string, number>>('search.results.widths', {}, isWidths, 'search.widths')
export const [pluginSort, setPluginSort] = persisted<SortState>('search.plugins.sort', DEFAULT_PLUGIN_SORT, isSort(PLUGIN_COLS), 'search.pluginSort')
export const [pluginWidths, setPluginWidths] = persisted<Record<string, number>>('search.plugins.widths', {}, isWidths, 'search.pluginWidths')
