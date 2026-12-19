import type { BuildInfo, DirectoryMode, Preferences } from './types'
import { getJSON, getText, post, postJSON } from './http'

/** "v5.0.2" */
export const appVersion = (): Promise<string> => getText('app/version')
/** "2.11.2" */
export const webapiVersion = (): Promise<string> => getText('app/webapiVersion')
export const buildInfo = (): Promise<BuildInfo> => getJSON<BuildInfo>('app/buildInfo')
export const shutdown = (): Promise<string> => post('app/shutdown')
export const preferences = (): Promise<Preferences> => getJSON<Preferences>('app/preferences')
/** Saves only the keys given. */
export const setPreferences = (changed: Preferences): Promise<string> => post('app/setPreferences', { json: JSON.stringify(changed) })
export const defaultSavePath = (): Promise<string> => getText('app/defaultSavePath')
export const networkInterfaces = (): Promise<{ name: string; value: string }[]> => getJSON('app/networkInterfaceList')
export const networkInterfaceAddresses = (iface: string): Promise<string[]> => getJSON('app/networkInterfaceAddressList', { iface })
/** 5.0+: the entries of a folder on the server, for path completion. Rejects (404/400) on older servers or bad paths. */
export const directoryContent = (dirPath: string, mode: DirectoryMode = 'dirs'): Promise<string[]> =>
  postJSON<string[]>('app/getDirectoryContent', { dirPath, mode })
/** 5.0+ */
export const sendTestEmail = (): Promise<string> => post('app/sendTestEmail')
/** The WebUI API key (Web API 2.14.1+, qBittorrent 5.2+): made / replaced, and removed, by requests of their own. */
export const rotateApiKey = async (): Promise<string> => (await postJSON<{ apiKey: string }>('app/rotateAPIKey')).apiKey
export const deleteApiKey = (): Promise<string> => post('app/deleteAPIKey')
