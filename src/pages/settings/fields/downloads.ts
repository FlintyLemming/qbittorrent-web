import type { Opt, Section } from '../model'

/** "Relocate" (true) or "switch to manual mode" (false), as the API's *_tmm_enabled flags say. */
const relocate = (what: 'one' | 'affected'): readonly Opt[] => [
  { value: 'true', label: `o.tmm.relocate_${what}` },
  { value: 'false', label: `o.tmm.manual_${what}` },
]

/** 下载: adding torrents, files, saving management, watched folders, e-mail and external programs. */
export const downloads: readonly Section[] = [
  {
    id: 'adding',
    fields: [
      {
        id: 'torrent_content_layout',
        kind: 'select',
        options: [
          { value: 'Original', label: 'o.layout.Original' },
          { value: 'Subfolder', label: 'o.layout.Subfolder' },
          { value: 'NoSubfolder', label: 'o.layout.NoSubfolder' },
        ],
      },
      { id: 'add_to_top_of_queue', kind: 'switch' },
      { id: 'add_stopped_enabled', kind: 'switch' },
      // qBittorrent 4.x named it so; 5.0 renamed it add_stopped_enabled.
      { id: 'start_paused_enabled', kind: 'switch', label: 'f.add_stopped_enabled', unless: 'add_stopped_enabled' },
      {
        id: 'torrent_stop_condition',
        kind: 'select',
        help: true,
        options: [
          { value: 'None', label: 'common.none' },
          { value: 'MetadataReceived', label: 'o.stop.MetadataReceived' },
          { value: 'FilesChecked', label: 'o.stop.FilesChecked' },
        ],
      },
      {
        id: 'auto_delete_mode',
        kind: 'select',
        options: [
          { value: '0', label: 'o.autodel.0' },
          { value: '1', label: 'o.autodel.1' },
          { value: '2', label: 'o.autodel.2' },
        ],
      },
      { id: 'merge_trackers', kind: 'switch', help: true },
    ],
  },
  {
    // 5.3+: replaces export_dir / export_dir_fin. Relative folders are inside qBittorrent's data folder.
    id: 'backup',
    fields: [
      { id: 'torrent_files_backup_enabled', kind: 'switch' },
      { id: 'torrent_files_backup_dir', kind: 'path', pathMode: 'dirs', help: 'h.backup_dir', dependsOn: 'torrent_files_backup_enabled' },
      { id: 'torrent_files_finished_backup_dir_enabled', kind: 'switch' },
      {
        id: 'torrent_files_finished_backup_dir',
        kind: 'path',
        pathMode: 'dirs',
        help: 'h.backup_dir',
        dependsOn: 'torrent_files_finished_backup_dir_enabled',
      },
      { id: 'remove_torrent_file_backup', kind: 'switch' },
    ],
  },
  {
    id: 'files',
    fields: [
      { id: 'preallocate_all', kind: 'switch' },
      { id: 'incomplete_files_ext', kind: 'switch' },
      { id: 'use_unwanted_folder', kind: 'switch' },
      { id: 'excluded_file_names_enabled', kind: 'switch' },
      { id: 'excluded_file_names', kind: 'textarea', help: true, rows: 4, dependsOn: 'excluded_file_names_enabled' },
    ],
  },
  {
    id: 'saving',
    fields: [
      {
        id: 'auto_tmm_enabled',
        kind: 'select',
        help: true,
        options: [
          { value: 'false', label: 'o.tmm.manual' },
          { value: 'true', label: 'o.tmm.auto' },
        ],
      },
      { id: 'torrent_changed_tmm_enabled', kind: 'select', options: relocate('one') },
      { id: 'save_path_changed_tmm_enabled', kind: 'select', options: relocate('affected') },
      { id: 'category_changed_tmm_enabled', kind: 'select', options: relocate('affected') },
      // Gone in 5.2: subcategories are always on.
      { id: 'use_subcategories', kind: 'switch' },
      { id: 'use_category_paths_in_manual_mode', kind: 'switch' },
      { id: 'save_path', kind: 'path', pathMode: 'dirs', required: true },
      { id: 'temp_path_enabled', kind: 'switch' },
      { id: 'temp_path', kind: 'path', pathMode: 'dirs', required: true, dependsOn: 'temp_path_enabled' },
      // Up to 5.2; 5.3 keeps backups instead (the backup card).
      { id: 'export_dir', kind: 'optpath', pathMode: 'dirs' },
      { id: 'export_dir_fin', kind: 'optpath', pathMode: 'dirs' },
    ],
  },
  { id: 'scan', note: true, extra: 'scan-dirs', fields: [] },
  {
    id: 'mail',
    actions: ['test-email'],
    fields: [
      { id: 'mail_notification_enabled', kind: 'switch' },
      { id: 'mail_notification_sender', kind: 'text', dependsOn: 'mail_notification_enabled' },
      { id: 'mail_notification_email', kind: 'text', dependsOn: 'mail_notification_enabled' },
      { id: 'mail_notification_smtp', kind: 'text', dependsOn: 'mail_notification_enabled' },
      // Up to 5.2: a switch; 5.3 picks the kind of encryption (SMTPEncryptionType's names).
      { id: 'mail_notification_ssl_enabled', kind: 'switch', dependsOn: 'mail_notification_enabled' },
      {
        id: 'mail_notification_encryption_type',
        kind: 'select',
        help: true,
        options: [
          { value: 'None', label: 'common.none' },
          { value: 'STARTTLS', label: 'o.smtp.STARTTLS' },
          { value: 'SMTPS', label: 'o.smtp.SMTPS' },
        ],
        dependsOn: 'mail_notification_enabled',
      },
      { id: 'mail_notification_auth_enabled', kind: 'switch', dependsOn: 'mail_notification_enabled' },
      {
        id: 'mail_notification_username',
        kind: 'text',
        dependsOn: ['mail_notification_enabled', 'mail_notification_auth_enabled'],
      },
      {
        id: 'mail_notification_password',
        kind: 'password',
        presentIf: 'mail_notification_auth_enabled',
        dependsOn: ['mail_notification_enabled', 'mail_notification_auth_enabled'],
      },
    ],
  },
  {
    id: 'autorun',
    note: true,
    fields: [
      { id: 'autorun_on_torrent_added_enabled', kind: 'switch' },
      { id: 'autorun_on_torrent_added_program', kind: 'text', mono: true, dependsOn: 'autorun_on_torrent_added_enabled' },
      { id: 'autorun_enabled', kind: 'switch' },
      { id: 'autorun_program', kind: 'text', mono: true, dependsOn: 'autorun_enabled' },
    ],
  },
]
