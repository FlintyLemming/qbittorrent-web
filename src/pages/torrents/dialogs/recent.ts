import { persisted } from '~/state/persist'
import { rememberPath } from '~/lib/paths'

/** Save paths used lately (add, set location, categories), most recent first: offered by every path field. */
const [recent, setRecent] = persisted<string[]>('actions.paths', [], (v) => v.every((p) => typeof p === 'string'))

export const recentPaths = recent

export function pushRecentPath(path: string): void {
  if (path.trim()) setRecent((l) => rememberPath(l, path))
}
