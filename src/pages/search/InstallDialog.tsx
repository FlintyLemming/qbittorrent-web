import { createSignal } from 'solid-js'
import { t } from '~/i18n'
import { createSubmit, Dialog, DialogFoot, openModal } from '~/ui/Dialog'
import { parseSources } from './results'

/** qBittorrent's wiki page listing third-party search plugins. */
export const PLUGIN_LIST_URL = 'https://github.com/qbittorrent/search-plugins/wiki/Unofficial-search-plugins'

/**
 * Asks for plugins to install: links to .py files or paths of files on the server, one per line (qBittorrent's
 * search/installPlugin takes both), and sends them with `install` while the dialog stays open: a refusal (no Python on
 * the server) is shown in it, with what was typed. Resolves true once sent, false when cancelled. Ctrl/⌘+Enter installs.
 */
export function openInstallDialog(install: (sources: string[]) => Promise<void>): Promise<boolean> {
  return openModal<boolean>((done) => {
    const [text, setText] = createSignal('')
    const { busy, error, setError, submit } = createSubmit(
      async () => {
        const { sources, bad } = parseSources(text())
        const problem = bad.length ? t('search.install_bad', { s: bad[0]! }) : sources.length ? '' : t('search.install_empty')
        if (problem) {
          setError(problem)
          return false
        }
        await install(sources)
      },
      () => done(true),
    )
    return (
      <Dialog
        open
        title={t('search.install_title')}
        width={520}
        onClose={() => done(false)}
        onConfirm={() => void submit()}
        footer={<DialogFoot error={error()} busy={busy()} okText={t('search.install_ok')} onCancel={() => done(false)} onOk={() => void submit()} />}
      >
        <label class="dlg-label">
          <span>{t('search.install_sources')}</span>
          <textarea
            class="mg-textarea sr-src"
            rows={5}
            value={text()}
            placeholder={t('search.install_placeholder')}
            spellcheck={false}
            autocomplete="off"
            aria-invalid={error() ? 'true' : undefined}
            onInput={(e) => {
              setText(e.currentTarget.value)
              setError('')
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && (e.ctrlKey || e.metaKey) && !e.isComposing) {
                e.preventDefault()
                void submit()
              }
            }}
          />
        </label>
        <p class="dlg-cap sr-cap">
          {t('search.install_hint')}{' '}
          <a href={PLUGIN_LIST_URL} target="_blank" rel="noopener noreferrer">
            {t('search.plugin_list')}
          </a>
        </p>
      </Dialog>
    )
  })
}
