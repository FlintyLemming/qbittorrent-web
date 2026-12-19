import { locale, setLocale, t, type Locale } from '~/i18n'
import { Button } from '~/ui/Button'

/** Compact button that toggles between zh-CN and en when no signed-in user menu is available. */
export function LocaleToggle(props: { class?: string }) {
  const next = (): Locale => (locale() === 'zh-CN' ? 'en' : 'zh-CN')
  return (
    <Button
      variant="ghost"
      class={['topbar-lang', props.class].filter(Boolean).join(' ')}
      title={t('user.language_toggle')}
      aria-label={t('user.language_toggle')}
      onClick={() => void setLocale(next())}
    >
      {locale() === 'zh-CN' ? 'EN' : '中文'}
    </Button>
  )
}
