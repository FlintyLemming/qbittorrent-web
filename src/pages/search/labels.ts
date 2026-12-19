/** Names of search choices in the page's language. */
import type { DictKey } from '~/i18n'
import { t } from '~/i18n'
import type { Job } from './jobs'
import { displayName, isKnownCategory, unionCategories, type Category, type KnownCategory } from './options'
import { plugins } from './plugins'

const CATEGORY_KEYS: Record<KnownCategory, DictKey> = {
  anime: 'search.cat_anime',
  books: 'search.cat_books',
  games: 'search.cat_games',
  movies: 'search.cat_movies',
  music: 'search.cat_music',
  pictures: 'search.cat_pictures',
  software: 'search.cat_software',
  tv: 'search.cat_tv',
}

/** qBittorrent's own categories in the page's language (the server names them in its own); a plugin's others as sent. */
export const categoryLabel = (c: Category): string => (isKnownCategory(c.id) ? t(CATEGORY_KEYS[c.id]) : c.name)

/** A category id as the search bar showed it. */
export function categoryIdLabel(id: string): string {
  if (id === 'all') return t('search.cat_all')
  const c = unionCategories(plugins()).find((x) => x.id === id)
  return categoryLabel(c ?? { id, name: id })
}

/** The plugin choice of a search: all plugins, the enabled ones, or one plugin by its display name. */
export function pluginChoiceLabel(choice: string): string {
  if (choice === 'all') return t('search.plugins_all')
  if (choice === 'enabled') return t('search.plugins_enabled')
  const p = plugins().find((x) => x.name === choice)
  return p ? displayName(p) : choice
}

/** A search's state as the status bar and its tab tell it. */
export function jobStatusText(job: Job): string {
  if (job.offline() && job.polling) return t('common.offline_retrying')
  switch (job.status()) {
    case 'running':
      return t('search.st_running')
    case 'stopping':
      return t('search.st_stopping')
    case 'done':
      return t('search.st_done')
    case 'stopped':
      return t('search.st_stopped')
    case 'failed':
      return t('search.st_failed', { msg: job.error() })
    case 'gone':
      return t('search.st_gone')
  }
}
