import type { Preferences } from '~/api/types'

interface Loc {
  protocol: string
  hostname: string
  port: string
  pathname: string
}

/**
 * Where the WebUI answers after a save that changes its port or protocol (qBittorrent restarts its web server there),
 * or null when the save changes neither. `location.hostname` keeps an IPv6 address in brackets already.
 */
export function movedWebUiUrl(payload: Preferences, prefs: Preferences, loc: Loc): string | null {
  if (!('web_ui_port' in payload) && !('use_https' in payload)) return null
  const https = ('use_https' in payload ? payload.use_https : prefs.use_https) === true
  const port = Number('web_ui_port' in payload ? payload.web_ui_port : prefs.web_ui_port)
  return `${https ? 'https' : 'http'}://${loc.hostname}:${port}${loc.pathname}`
}

/** The page talks to qBittorrent's own port (a reverse proxy would sit on another one, and must be updated by hand). */
export function isDirect(loc: Loc, prefs: Preferences): boolean {
  const port = loc.port || (loc.protocol === 'https:' ? '443' : '80')
  return port === String(prefs.web_ui_port)
}
