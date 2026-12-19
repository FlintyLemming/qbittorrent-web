import { createEffect, createMemo, untrack } from 'solid-js'
import { unwrap } from 'solid-js/store'
import type { Torrent } from '~/api/types'
import { apiAtLeast } from '~/api/version'
import { subcategoriesOn, sync, torrentList } from '~/state/sync'
import {
  categoryRows,
  filterTorrents,
  hasTrackerStatuses,
  isTrackerStatus,
  sideCounts,
  trackerIndexFromMap,
  trackerIndexFromTorrents,
  type FilterContext,
} from './filters'
import { filters, folded, setFilters, sort } from './prefs'
import { compareText, nameRanks, sameOrder, sortTorrents } from './sorting'

/**
 * What the page derives from the live store: the rows on screen (filtered and sorted), the sidebar's counts and lists.
 *
 * Filtering, sorting and counting read thousands of fields. Instead of subscribing to each, they run once per maindata
 * answer (every answer carries a new `rid`) and read the raw store untracked: 5,000 torrents cost a few milliseconds per
 * refresh. Cells read their own fields reactively, so a changed speed updates its text alone. Call inside a component.
 */
export function createTorrentData() {
  const refresh = () => {
    void sync.rid
    torrentList()
  }
  const rawList = (): Torrent[] => Object.values(unwrap(sync.torrents))
  /** Categories nest: a server setting before Web API 2.15, always on since (maindata no longer says). */
  const subcategories = () => subcategoriesOn()
  /** 跟踪器错误 / 其他错误 / 警告 in the tracker list: qBittorrent 5.2+ (Web API 2.11.7) flags each torrent's tracker trouble. */
  const trackerStatuses = createMemo(() => hasTrackerStatuses(apiAtLeast('2.11.7'), torrentList()[0]))

  /** Name order and lower-cased names: tracked on the names themselves, which rarely change. */
  const names = createMemo(() => {
    const list = torrentList()
    return { ranks: nameRanks(list), lower: new Map(list.map((x) => [x.hash, x.name.toLowerCase()])) }
  })
  const trackers = createMemo(() => {
    refresh()
    return untrack(() => {
      const raw = unwrap(sync.torrents)
      const list = rawList()
      return sync.hasTrackerMap ? trackerIndexFromMap(unwrap(sync.trackers), (h) => h in raw, list) : trackerIndexFromTorrents(list)
    })
  })
  const ctx = createMemo<FilterContext>(() => {
    const n = names()
    return { subcategories: subcategories(), trackers: trackers(), lowerName: (x) => n.lower.get(x.hash) ?? x.name.toLowerCase() }
  })

  /** The hashes on screen, in order. The same array while nothing moved, so nothing downstream re-runs. */
  const order = createMemo<string[]>((prev) => {
    refresh()
    const f = filters()
    const s = sort()
    const c = ctx()
    const ranks = names().ranks
    const next = untrack(() => {
      const shown = filterTorrents(rawList(), f, c)
      return sortTorrents(shown, s.col, s.desc, (x) => ranks.get(x.hash) ?? 0).map((x) => x.hash)
    })
    return sameOrder(prev, next) ? prev : next
  }, [])

  const counts = createMemo(() => {
    refresh()
    const c = ctx()
    return untrack(() => sideCounts(rawList(), c))
  })
  const categoryNames = createMemo(() => Object.keys(sync.categories))
  const categories = createMemo(() =>
    categoryRows(categoryNames(), subcategories(), new Set(folded().filter((f) => f.startsWith('cat:')).map((f) => f.slice(4)))),
  )
  const tags = createMemo(() => [...sync.tags].sort(compareText))
  const trackerHosts = createMemo(() => {
    const hosts = [...trackers().hosts.keys()].sort(compareText)
    // A tracker that went quiet stays listed while it is the filter, so it can be seen and switched off.
    const cur = filters().tracker
    if (cur && !isTrackerStatus(cur) && !hosts.includes(cur)) hosts.push(cur)
    return hosts
  })

  // A category or tag that was removed is no filter any more, nor a tracker trouble entry the server cannot fill (one
  // kept from a newer qBittorrent).
  createEffect(() => {
    if (!sync.ready) return
    const f = filters()
    const cat = f.category
    // A parent shown only for its subcategories is gone too when they are off (a setting before Web API 2.15).
    const sub = subcategories()
    const catGone = !!cat && !categoryNames().some((n) => n === cat || (sub && n.startsWith(cat + '/')))
    const tagGone = !!f.tag && !sync.tags.includes(f.tag)
    const trackerGone = isTrackerStatus(f.tracker) && !trackerStatuses()
    if (catGone || tagGone || trackerGone) {
      setFilters({
        ...f,
        ...(catGone ? { category: null } : {}),
        ...(tagGone ? { tag: null } : {}),
        ...(trackerGone ? { tracker: null } : {}),
      })
    }
  })

  return { rawList, subcategories, trackerStatuses, ctx, order, counts, categoryNames, categories, tags, trackerHosts }
}
