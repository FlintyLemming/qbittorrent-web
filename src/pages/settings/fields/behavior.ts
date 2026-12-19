import type { Section } from '../model'

/** 行为: the log file and a few general switches (the interface language is the user menu's). */
export const behavior: readonly Section[] = [
  {
    id: 'log',
    fields: [
      { id: 'file_log_enabled', kind: 'switch' },
      { id: 'file_log_path', kind: 'path', pathMode: 'dirs', dependsOn: 'file_log_enabled' },
      { id: 'file_log_backup_enabled', kind: 'switch', dependsOn: 'file_log_enabled' },
      {
        id: 'file_log_max_size',
        kind: 'number',
        unit: 'kib',
        min: 1,
        max: 1024000,
        dependsOn: ['file_log_enabled', 'file_log_backup_enabled'],
      },
      { id: 'file_log_delete_old', kind: 'switch', dependsOn: 'file_log_enabled' },
      {
        id: 'file_log_age',
        kind: 'number',
        min: 1,
        max: 365,
        companion: 'file_log_age_type',
        dependsOn: ['file_log_enabled', 'file_log_delete_old'],
      },
      {
        id: 'file_log_age_type',
        kind: 'select',
        options: [
          { value: '0', label: 'o.age.0' },
          { value: '1', label: 'o.age.1' },
          { value: '2', label: 'o.age.2' },
        ],
        dependsOn: ['file_log_enabled', 'file_log_delete_old'],
      },
      { id: 'performance_warning', kind: 'switch', help: true },
    ],
  },
  {
    id: 'misc',
    fields: [
      { id: 'status_bar_external_ip', kind: 'switch' },
      // 5.1+: whether qBittorrent's own interfaces ask before deleting torrents.
      { id: 'confirm_torrent_deletion', kind: 'switch' },
      { id: 'delete_torrent_content_files', kind: 'switch', help: true },
    ],
  },
  {
    // 5.3+: search tabs (and their results) kept across restarts.
    id: 'search',
    fields: [
      { id: 'store_search_jobs', kind: 'switch', help: true },
      { id: 'store_search_job_results', kind: 'switch', dependsOn: 'store_search_jobs' },
    ],
  },
]
