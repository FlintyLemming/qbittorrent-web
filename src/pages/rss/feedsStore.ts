import { createSignal, type Accessor } from 'solid-js'
import { createStore, reconcile } from 'solid-js/store'
import * as rssApi from '~/api/rss'
import type { RssFolder } from '~/api/types'
import { errorText } from '~/lib/errors'
import { applyPending, buildTree, markRead, type FolderNode, type PendingRead } from './model'

export type LoadStatus = 'loading' | 'ready' | 'error'

export interface FeedsStore {
  /** The tree, null until the first answer. Rows read it through the store, so a poll re-renders only what changed. */
  root: Accessor<FolderNode | null>
  /** Bumped whenever new data is applied (the root keeps its identity across polls, so it cannot say so itself). */
  version: Accessor<number>
  status: Accessor<LoadStatus>
  /** The last poll's failure ('' after a good one); the tree stays as it was. */
  error: Accessor<string>
  /** Asks rss/items again; an answer that left before a newer request is dropped. */
  load: () => Promise<void>
  /** After a failed first load: shows the spinner again while it asks. */
  retry: () => Promise<void>
  /** Shows an article (or a whole feed / folder) as read at once, and keeps it so until the server agrees. */
  markReadLocal: (path: string, articleId?: string) => void
}

/** How long a read mark is re-applied to answers: covers a poll already under way when it was sent. */
const PENDING_MS = 20_000

/** The last answer, so coming back to the page shows the feeds at once while they refresh. */
let cache: RssFolder | null = null

/** Forgets the last answer (tests; nothing else needs to). */
export function resetFeedsCache(): void {
  cache = null
}

export function createFeedsStore(): FeedsStore {
  const [state, setState] = createStore<{ root: FolderNode | null }>({ root: null })
  const [status, setStatus] = createSignal<LoadStatus>(cache ? 'ready' : 'loading')
  const [error, setError] = createSignal('')
  const [version, setVersion] = createSignal(0)
  let raw: RssFolder | null = cache
  let pending: PendingRead[] = []
  let latest = 0

  // Rows stay mounted across polls: reconcile matches tree nodes (id = path) and articles (id) by key.
  const apply = () => {
    if (!raw) return
    setState('root', reconcile(buildTree(raw), { key: 'id', merge: false }))
    setVersion((v) => v + 1)
  }
  apply()

  async function load(): Promise<void> {
    const mine = ++latest
    try {
      const data = await rssApi.items(true)
      if (mine !== latest) return
      pending = applyPending(data, pending, Date.now())
      raw = cache = data
      apply()
      setStatus('ready')
      setError('')
    } catch (e) {
      if (mine !== latest) return
      setError(errorText(e))
      if (!raw) setStatus('error')
    }
  }

  function markReadLocal(path: string, articleId?: string): void {
    pending.push({ path, articleId, until: Date.now() + PENDING_MS })
    if (raw && markRead(raw, path, articleId)) apply()
  }

  const retry = () => {
    if (!raw) setStatus('loading')
    return load()
  }

  return { root: () => state.root, version, status, error, load, retry, markReadLocal }
}
