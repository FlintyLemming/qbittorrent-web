import { createSignal, Show } from 'solid-js'
import type { Preferences } from '~/api/types'
import { t } from '~/i18n'
import { persisted } from '~/state/persist'
import { loadQbPrefs, qbPrefs } from '~/state/qbprefs'
import { Dialog, openModal } from '~/ui/Dialog'
import { Checkbox } from '~/ui/Field'
import { NameList } from './parts'

/** "Also delete the files" as it was last set here, for servers without a default of their own (before 5.0). */
const [deleteFilesPref, setDeleteFilesPref] = persisted<boolean>('actions.deleteFiles', false)

/** The server's default for "also delete the files" (`delete_torrent_content_files`, 5.0+); undefined when it has none. */
export function serverDeleteFiles(p: Preferences | null): boolean | undefined {
  const v = p?.delete_torrent_content_files
  return typeof v === 'boolean' ? v : undefined
}

/** Whether deleted files go to the trash (`torrent_content_remove_option` = "MoveToTrash", 5.0+) rather than for good. */
const toTrash = (p: Preferences | null): boolean => p?.torrent_content_remove_option === 'MoveToTrash'

/**
 * Asks before torrents leave the transfer list, naming them, with "also delete the files": ticked as the server's
 * default says (5.0+), else as it was last left here. Resolves to the choice, or null when cancelled.
 */
export function deleteDialog(names: readonly string[]): Promise<{ deleteFiles: boolean } | null> {
  return openModal<{ deleteFiles: boolean } | null>((done) => {
    const [deleteFiles, setDeleteFiles] = createSignal(serverDeleteFiles(qbPrefs()) ?? deleteFilesPref())
    let touched = false
    // Preferences not loaded yet: the server's default applies once they are, unless the box was changed meanwhile.
    if (!qbPrefs())
      void loadQbPrefs().then(
        (p) => {
          const v = serverDeleteFiles(p)
          if (!touched && v !== undefined) setDeleteFiles(v)
        },
        () => {},
      )
    const confirm = () => {
      if (serverDeleteFiles(qbPrefs()) === undefined) setDeleteFilesPref(deleteFiles())
      done({ deleteFiles: deleteFiles() })
    }
    return (
      <Dialog
        open
        title={t('actions.delete_title')}
        width={460}
        danger
        okText={t('actions.delete_ok')}
        onClose={() => done(null)}
        onConfirm={confirm}
      >
        <p class="dlg-msg">
          {names.length === 1 ? t('actions.delete_one', { name: names[0]! }) : t('actions.delete_many', { n: names.length })}
        </p>
        <Show when={names.length > 1}>
          <NameList names={names} />
        </Show>
        <Checkbox
          label={t('actions.delete_files')}
          checked={deleteFiles()}
          onChange={(v) => {
            touched = true
            setDeleteFiles(v)
          }}
        />
        <Show when={deleteFiles()}>
          <p class="ta-warn" role="note">
            {toTrash(qbPrefs()) ? t('actions.delete_files_trash') : t('actions.delete_files_warn')}
          </p>
        </Show>
      </Dialog>
    )
  })
}
