import type { SearchPlugin, SearchResults, SearchStatus } from './types'
import { getJSON, post, postJSON } from './http'

/** Starts a search job; `plugins` is 'all', 'enabled' or names joined by '|'. Rejects 409 when too many jobs run. */
export const start = (pattern: string, plugins: string, category: string): Promise<{ id: number }> =>
  postJSON<{ id: number }>('search/start', { pattern, plugins, category })
export const stop = (id: number) => post('search/stop', { id })
export const status = (id?: number): Promise<SearchStatus[]> => getJSON<SearchStatus[]>('search/status', { id })
export const results = (id: number, offset = 0, limit = 0): Promise<SearchResults> =>
  getJSON<SearchResults>('search/results', { id, offset, limit: limit || undefined })
export const remove = (id: number) => post('search/delete', { id })

export const plugins = (): Promise<SearchPlugin[]> => getJSON<SearchPlugin[]>('search/plugins')
/** URLs or server file paths, joined by '|'. */
export const installPlugin = (sources: string[]) => post('search/installPlugin', { sources: sources.join('|') })
export const uninstallPlugin = (names: string[]) => post('search/uninstallPlugin', { names: names.join('|') })
export const enablePlugin = (names: string[], enable: boolean) => post('search/enablePlugin', { names: names.join('|'), enable })
export const updatePlugins = () => post('search/updatePlugins')
/** 5.0+: downloads a result's file through its plugin (for links the server, not the browser, must fetch). */
export const downloadTorrent = (torrentUrl: string, pluginName: string) => post('search/downloadTorrent', { torrentUrl, pluginName })
