import type { Section } from '../model'

/** RSS: fetching feeds, the auto downloader and its smart episode filter. */
export const rss: readonly Section[] = [
  {
    id: 'reader',
    fields: [
      { id: 'rss_processing_enabled', kind: 'switch' },
      { id: 'rss_refresh_interval', kind: 'number', unit: 'min', min: 1, dependsOn: 'rss_processing_enabled' },
      { id: 'rss_fetch_delay', kind: 'number', unit: 's', min: 0, help: true, dependsOn: 'rss_processing_enabled' },
      { id: 'rss_max_articles_per_feed', kind: 'number', min: 1, dependsOn: 'rss_processing_enabled' },
    ],
  },
  {
    id: 'auto',
    actions: ['rss-rules'],
    fields: [{ id: 'rss_auto_downloading_enabled', kind: 'switch', help: true }],
  },
  {
    id: 'smart',
    fields: [
      { id: 'rss_download_repack_proper_episodes', kind: 'switch' },
      { id: 'rss_smart_episode_filters', kind: 'textarea', help: true, rows: 4, mono: true },
    ],
  },
]
