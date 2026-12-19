
/**
 * The WebUI's API key (qBittorrent 5.2+, Web API 2.14.1): app/preferences reports it as `web_ui_api_key` ('' when there
 * is none); programs send it as "Authorization: Bearer <key>" instead of signing in. It is made and removed by requests
 * of their own, which take effect at once, never by app/setPreferences.
 */
export { deleteApiKey, rotateApiKey } from '~/api/app'

/** The key as qBittorrent's own options page shows it: the first 4 and last 6 characters, dots between. */
export function maskApiKey(key: string): string {
  if (key.length <= 10) return '•'.repeat(key.length)
  return key.slice(0, 4) + '•'.repeat(key.length - 10) + key.slice(-6)
}
