import { createSignal } from 'solid-js'
import { createStore } from 'solid-js/store'
import { t } from '~/i18n'
import { createSubmit, Dialog, DialogFoot, openModal } from '~/ui/Dialog'
import { shareLimitsOf, type ShareError, type ShareForm, type ShareLimits } from './limits'
import { ShareLimitsFields, shareErrorText, Subject } from './parts'

/**
 * Share limits of torrents (torrents/setShareLimits): the global ones, none, or their own ratio, seeding time and
 * inactive seeding time. Resolves to whether they were set.
 */
export function shareLimitsDialog(o: {
  names: readonly string[]
  form: ShareForm
  /** Inactive seeding time (qBittorrent 4.6+). */
  inactive: boolean
  submit: (limits: ShareLimits) => Promise<void>
}): Promise<boolean> {
  return openModal<boolean>((done) => {
    const [form, setForm] = createStore<ShareForm>({ ...o.form })
    const [bad, setBad] = createSignal<ShareError | null>(null)
    // The dialog's first focus is the mode in use (a radio group's own stop), not the first one.
    const { busy, error, setError, submit } = createSubmit(
      async () => {
        const limits = shareLimitsOf(form)
        if ('error' in limits) {
          setBad(limits.error)
          setError(shareErrorText(limits.error))
          return false
        }
        await o.submit(limits)
      },
      () => done(true),
    )
    return (
      <Dialog
        open
        title={t('actions.share_title')}
        width={460}
        onClose={() => done(false)}
        onConfirm={() => void submit()}
        footer={<DialogFoot error={error()} busy={busy()} onCancel={() => done(false)} onOk={() => void submit()} />}
      >
        <Subject names={o.names} />
        <ShareLimitsFields
          form={form}
          inactive={o.inactive}
          invalid={bad()}
          onChange={(patch) => {
            setForm(patch)
            setBad(null)
            setError('')
          }}
        />
      </Dialog>
    )
  })
}
