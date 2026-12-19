import * as appApi from '~/api/app'
import { locale, setLocale, t, type Locale } from '~/i18n'
import { markShutdown, signOut, username } from '~/state/session'
import { setThemeMode, themeMode, type ThemeMode } from '~/state/theme'
import { narrow } from '~/state/viewport'
import { IconButton } from '~/ui/Button'
import { confirmDialog } from '~/ui/Dialog'
import { Icon } from '~/ui/Icon'
import { openMenuFrom, openSheet, type MenuItem } from '~/ui/Menu'
import { toast } from '~/ui/Toast'
import { openAbout } from './AboutDialog'

const LOCALES: { id: Locale; label: string }[] = [
  { id: 'zh-CN', label: '中文' },
  { id: 'en', label: 'English' },
]
const THEMES: { id: ThemeMode; key: 'theme.system' | 'theme.light' | 'theme.dark' }[] = [
  { id: 'system', key: 'theme.system' },
  { id: 'light', key: 'theme.light' },
  { id: 'dark', key: 'theme.dark' },
]

async function shutdown(): Promise<void> {
  const ok = await confirmDialog({ title: t('user.shutdown'), message: t('user.shutdown_confirm'), okText: t('user.shutdown_ok'), danger: true })
  if (!ok) return
  try {
    await appApi.shutdown()
    markShutdown()
  } catch (e) {
    toast.error(t('common.failed', { msg: e instanceof Error ? e.message : String(e) }))
  }
}

function buildItems(): MenuItem[] {
  return [
    ...LOCALES.map<MenuItem>((l) => ({
      id: 'lang-' + l.id,
      label: `${t('user.language')} · ${l.label}`,
      checked: locale() === l.id,
      radio: true,
      onSelect: () => void setLocale(l.id),
    })),
    { separator: true },
    ...THEMES.map<MenuItem>((m) => ({
      id: 'theme-' + m.id,
      label: `${t('user.theme')} · ${t(m.key)}`,
      checked: themeMode() === m.id,
      radio: true,
      onSelect: () => setThemeMode(m.id),
    })),
    { separator: true },
    { id: 'about', label: t('user.about'), icon: 'info', onSelect: () => void openAbout() },
    { id: 'logout', label: t('user.logout'), icon: 'logout', onSelect: () => void signOut() },
    { separator: true },
    { id: 'shutdown', label: t('user.shutdown'), icon: 'power', danger: true, onSelect: () => void shutdown() },
  ]
}

// Reads the resolved theme off <html> so 'system' mode flips to the opposite of what is shown.
const isDark = (): boolean => themeMode() !== 'light' && (themeMode() === 'dark' || document.documentElement.dataset.theme === 'dark')
const toggleTheme = (): void => setThemeMode(isDark() ? 'light' : 'dark')

export function UserMenu() {
  const name = () => username() || 'admin'
  const open = (e: MouseEvent) => {
    const items = buildItems()
    const trigger = e.currentTarget as HTMLElement
    if (narrow()) openSheet(items, trigger.getAttribute('aria-label') ?? undefined, trigger)
    else openMenuFrom(e, items)
  }
  return (
    <>
      <IconButton variant="ghost" class="topbar-theme" icon={isDark() ? 'sun' : 'moon'} label={t('theme.toggle')} onClick={toggleTheme} />
      <button type="button" class="topbar-user" aria-label={t('user.menu_of', { name: name() })} aria-haspopup="menu" onClick={open}>
        <span class="topbar-avatar" aria-hidden="true">
          {name().slice(0, 1).toUpperCase()}
        </span>
        <span class="topbar-uname">{name()}</span>
        <Icon name="chevron-down" size={12} />
      </button>
    </>
  )
}
