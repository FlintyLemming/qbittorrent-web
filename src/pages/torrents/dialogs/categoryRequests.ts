import * as torrentsApi from '~/api/torrents'

/**
 * torrents/editCategory with the download path as the category dialog sets it: undefined = the global setting, '' = none,
 * else its own path. Going back to the global setting from a setting of its own must be said explicitly (null): since
 * Web API 2.16.2 the server keeps whatever a request leaves out.
 */
export function editCategory(name: string, savePath: string, downloadPath: string | undefined, hadOwnSetting: boolean): Promise<string> {
  return torrentsApi.editCategory(name, savePath, downloadPath === undefined && hadOwnSetting ? null : downloadPath)
}
