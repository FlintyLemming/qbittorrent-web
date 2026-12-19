import './styles/tokens.css'
import './styles/base.css'
import './styles/components.css'
import './styles/feedback.css'
import './styles/overlay.css'
import './styles/shell.css'
import './styles/auth.css'
import './styles/layout.css'
import './styles/table.css'
import './styles/toolbar.css'
import './styles/controls.css'
import './styles/manage.css'
import './styles/manage-forms.css'
import './styles/torrents.css'
import './styles/details.css'
import './styles/dialogs.css'
import './styles/settings.css'
import './styles/log.css'
import './styles/rss.css'
import './styles/search.css'
import './styles/touch.css'
import './styles/mobile.css' // last: its narrow-screen rules override the ones above
import { render } from 'solid-js/web'
import { App } from '~/App'
import { initI18n } from '~/i18n'
import { initRouter } from '~/state/router'
import { boot } from '~/state/session'
import { initTheme } from '~/state/theme'
import { initViewport, trackAppHeight } from '~/state/viewport'
import { installTapFence } from '~/ui/tapfence'
import { prepareToasts } from '~/ui/Toast'

async function start(): Promise<void> {
  initTheme()
  initViewport()
  trackAppHeight()
  installTapFence()
  await initI18n()
  initRouter()
  await boot()
  render(() => <App />, document.getElementById('root')!)
  prepareToasts()
}

void start()
