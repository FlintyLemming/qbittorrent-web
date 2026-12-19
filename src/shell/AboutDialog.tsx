import { createResource, For, Show } from 'solid-js'
import * as appApi from '~/api/app'
import { t } from '~/i18n'
import { appVersion, webapiVersion } from '~/state/session'
import { Dialog, openModal } from '~/ui/Dialog'
import { Spinner } from '~/ui/Feedback'
import { BrandLogo } from './BrandLogo'

/** Versions of qBittorrent, its libraries and this WebUI. */
export function openAbout(): Promise<void> {
  return openModal<void>((done) => {
    const [build] = createResource(() => appApi.buildInfo().catch(() => null))
    const rows = () => {
      const b = build()
      const out: [string, string][] = [
        [t('about.qbt'), appVersion() || '—'],
        [t('about.webapi'), webapiVersion() || '—'],
        [t('about.webui'), 'v' + __APP_VERSION__],
      ]
      if (b) {
        out.push([t('about.qt'), b.qt], [t('about.libtorrent'), b.libtorrent], [t('about.boost'), b.boost], [t('about.openssl'), b.openssl], [t('about.zlib'), b.zlib])
        if (b.platform) out.push([t('about.platform'), `${b.platform} · ${t('about.bitness', { n: b.bitness })}`])
        else if (b.bitness) out.push([t('about.platform'), t('about.bitness', { n: b.bitness })])
      }
      return out
    }
    return (
      <Dialog open title={t('about.title')} width={380} onClose={() => done()}>
        <div class="about">
          <div class="about-brand">
            <BrandLogo size={40} />
            <div>
              <div class="about-name">qBittorrent WebUI</div>
              <div class="about-sub">{appVersion()}</div>
            </div>
          </div>
          <dl class="about-list">
            <For each={rows()}>
              {([k, v]) => (
                <>
                  <dt>{k}</dt>
                  <dd>{v}</dd>
                </>
              )}
            </For>
          </dl>
          <Show when={build.loading}>
            <Spinner />
          </Show>
        </div>
      </Dialog>
    )
  })
}
