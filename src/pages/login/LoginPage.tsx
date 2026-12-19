import { createSignal, Show } from 'solid-js'
import { ApiError } from '~/api/http'
import { t } from '~/i18n'
import { LocaleToggle } from '~/i18n/LocaleToggle'
import { readJSON } from '~/lib/storage'
import { expired, signIn } from '~/state/session'
import { Button } from '~/ui/Button'
import { InfoBar } from '~/ui/Feedback'
import { Checkbox, TextInput } from '~/ui/Field'
import { AuthCard } from './AuthCard'

/** qBittorrent's own login (auth/login): name and password, the SID cookie does the rest. */
export function LoginPage() {
  const saved = readJSON<string>('qbw.user', '')
  const [user, setUser] = createSignal(saved)
  const [pass, setPass] = createSignal('')
  const [remember, setRemember] = createSignal(saved !== '')
  const [busy, setBusy] = createSignal(false)
  const [error, setError] = createSignal('')

  const submit = async (e: Event) => {
    e.preventDefault()
    if (busy() || !user()) return
    setBusy(true)
    setError('')
    try {
      const r = await signIn(user(), pass(), remember())
      if (r === 'fails') setError(t('login.failed'))
      else if (r === 'banned') setError(t('login.banned'))
    } catch (err) {
      setError(err instanceof ApiError && err.status === 0 ? t('common.network_error') : t('login.error', { msg: err instanceof Error ? err.message : String(err) }))
    } finally {
      setBusy(false)
    }
  }

  return (
    <AuthCard title={t('login.title')} siteTitle="qBittorrent">
      <form class="auth-form" onSubmit={submit}>
        <Show when={expired() && !error()}>
          <InfoBar role="status">{t('login.expired')}</InfoBar>
        </Show>
        <Show when={error()}>
          <InfoBar role="alert">{error()}</InfoBar>
        </Show>
        <TextInput
          value={user()}
          onInput={setUser}
          placeholder={t('login.username')}
          aria-label={t('login.username')}
          autocomplete="username"
          autofocus={!saved}
          name="username"
        />
        <TextInput
          type="password"
          value={pass()}
          onInput={setPass}
          placeholder={t('login.password')}
          aria-label={t('login.password')}
          autocomplete="current-password"
          autofocus={!!saved}
          name="password"
        />
        <Checkbox checked={remember()} onChange={setRemember} label={t('login.remember')} />
        <Button type="submit" variant="primary" class="auth-submit" disabled={busy() || !user()}>
          {t('login.submit')}
        </Button>
      </form>
      <div class="auth-foot">
        <LocaleToggle />
      </div>
    </AuthCard>
  )
}
