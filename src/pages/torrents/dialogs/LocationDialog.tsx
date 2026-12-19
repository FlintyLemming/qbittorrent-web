import { createSignal, createUniqueId, Show } from 'solid-js'
import { t } from '~/i18n'
import { pref } from '~/state/qbprefs'
import { createSubmit, Dialog, DialogFoot, openModal } from '~/ui/Dialog'
import { PathInput } from '~/ui/PathInput'
import { Subject } from './parts'
import { pushRecentPath, recentPaths } from './recent'

/**
 * Moves torrents' files to another folder (torrents/setLocation). Torrents under automatic management leave it, as
 * qBittorrent does, and the dialog says so. Resolves to whether they were moved.
 */
export function locationDialog(o: {
  names: readonly string[]
  /** The current save path, when the torrents share one. */
  initial: string
  anyAuto: boolean
  submit: (path: string) => Promise<void>
}): Promise<boolean> {
  return openModal<boolean>((done) => {
    const id = createUniqueId()
    const [path, setPath] = createSignal(o.initial)
    const { busy, error, setError, submit } = createSubmit(
      async () => {
        const p = path().trim()
        if (!p) {
          setError(t('actions.required'))
          return false
        }
        await o.submit(p)
        pushRecentPath(p)
      },
      () => done(true),
    )
    const suggestions = () => [pref('save_path', ''), ...recentPaths()].filter((p) => p && p !== o.initial)
    return (
      <Dialog
        open
        title={t('actions.location_title')}
        width={520}
        onClose={() => done(false)}
        onConfirm={() => void submit()}
        footer={<DialogFoot error={error()} busy={busy()} onCancel={() => done(false)} onOk={() => void submit()} />}
      >
        <Subject names={o.names} />
        <div class="ta-field">
          <label for={id}>{t('actions.location')}</label>
          <PathInput
            id={id}
            value={path()}
            suggestions={suggestions()}
            invalid={!!error()}
            onInput={(v) => {
              setPath(v)
              setError('')
            }}
          />
        </div>
        <Show when={o.anyAuto}>
          <p class="ta-note">{t('actions.location_auto_note')}</p>
        </Show>
      </Dialog>
    )
  })
}
