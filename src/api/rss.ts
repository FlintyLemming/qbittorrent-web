import type { RssFolder, RssRule } from './types'
import { getJSON, post } from './http'

/** Item paths join folder and feed names with backslashes: "Folder\\Feed". */
export const RSS_SEP = '\\'

/** The feed tree; `withData` includes each feed's articles. */
export const items = (withData = true): Promise<RssFolder> => getJSON<RssFolder>('rss/items', { withData })
export const addFolder = (path: string) => post('rss/addFolder', { path })
export const addFeed = (url: string, path?: string) => post('rss/addFeed', { url, path })
/** API 2.9.1+ */
export const setFeedURL = (path: string, url: string) => post('rss/setFeedURL', { path, url })
export const removeItem = (path: string) => post('rss/removeItem', { path })
export const moveItem = (itemPath: string, destPath: string) => post('rss/moveItem', { itemPath, destPath })
/** Without `articleId`, marks the whole feed (or folder) read. */
export const markAsRead = (itemPath: string, articleId?: string) => post('rss/markAsRead', { itemPath, articleId })
export const refreshItem = (itemPath: string) => post('rss/refreshItem', { itemPath })

export const rules = (): Promise<Record<string, RssRule>> => getJSON<Record<string, RssRule>>('rss/rules')
export const setRule = (ruleName: string, rule: Partial<RssRule>) => post('rss/setRule', { ruleName, ruleDef: JSON.stringify(rule) })
export const renameRule = (ruleName: string, newRuleName: string) => post('rss/renameRule', { ruleName, newRuleName })
export const removeRule = (ruleName: string) => post('rss/removeRule', { ruleName })
/** feed name → titles of the articles the rule matches */
export const matchingArticles = (ruleName: string): Promise<Record<string, string[]>> => getJSON('rss/matchingArticles', { ruleName })
