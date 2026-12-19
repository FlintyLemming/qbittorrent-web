import type { AddOptions } from '~/api/torrents'
import type { Category, Preferences } from '~/api/types'
import { t } from '~/i18n'
import { defaultShareForm, parseKiBField, shareLimitsOf, type ShareError, type ShareForm } from './limits'
import { categorySavePath } from '~/lib/paths'

/** The add dialog's options, their defaults from the server's preferences, and the request they make. */

export type ContentLayout = 'Original' | 'Subfolder' | 'NoSubfolder'
export type StopCondition = 'None' | 'MetadataReceived' | 'FilesChecked'

export const CONTENT_LAYOUTS: readonly ContentLayout[] = ['Original', 'Subfolder', 'NoSubfolder']
export const STOP_CONDITIONS: readonly StopCondition[] = ['None', 'MetadataReceived', 'FilesChecked']

export interface AddForm {
  autoTMM: boolean
  savePath: string
  useDownloadPath: boolean
  downloadPath: string
  category: string
  tags: string[]
  rename: string
  contentLayout: ContentLayout
  stopCondition: StopCondition
  start: boolean
  skipChecking: boolean
  sequential: boolean
  firstLast: boolean
  topOfQueue: boolean
  /** KiB/s, '' = unlimited */
  dlLimit: string
  upLimit: string
  share: ShareForm
}

/**
 * What the dialog keeps between uses (localStorage): the last category, the download order, "more options" open. The
 * save path is not kept: it follows the server's default and the category, and recent paths are offered by the field.
 */
export interface AddMemory {
  category: string
  sequential: boolean
  firstLast: boolean
  more: boolean
}

export const emptyMemory = (): AddMemory => ({ category: '', sequential: false, firstLast: false, more: false })

export function validMemory(v: AddMemory): boolean {
  return (
    typeof v.category === 'string' &&
    typeof v.sequential === 'boolean' &&
    typeof v.firstLast === 'boolean' &&
    typeof v.more === 'boolean'
  )
}

/** A preference of the fallback's type, or the fallback (missing on this server version, or not what it should be). */
function read<T extends string | number | boolean>(prefs: Preferences | null, key: string, fallback: T): T {
  const v = prefs?.[key]
  return typeof v === typeof fallback ? (v as T) : fallback
}

const oneOf = <T extends string>(list: readonly T[], v: string, fallback: T): T => (list.includes(v as T) ? (v as T) : fallback)

/** "Add stopped": `add_stopped_enabled` since 5.0, `start_paused_enabled` before. */
export const addsStopped = (prefs: Preferences | null): boolean =>
  read(prefs, 'add_stopped_enabled', read(prefs, 'start_paused_enabled', false))

/**
 * The save path to offer in manual mode: the category's own when the server uses category paths in manual mode
 * (`use_category_paths_in_manual_mode`), else the default save path.
 */
export function manualSavePath(prefs: Preferences | null, categories: Readonly<Record<string, Category>>, category: string): string {
  const base = read(prefs, 'save_path', '')
  const cat = category ? categories[category] : undefined
  return cat && read(prefs, 'use_category_paths_in_manual_mode', false) ? categorySavePath(cat, base) : base
}

/** Where the torrents go under automatic management: the category's path, else the default one. */
export function autoSavePath(prefs: Preferences | null, categories: Readonly<Record<string, Category>>, category: string): string {
  const base = read(prefs, 'save_path', '')
  return category ? categorySavePath(categories[category] ?? { name: category, savePath: '' }, base) : base
}

export function defaultForm(prefs: Preferences | null, memory: AddMemory, categories: Readonly<Record<string, Category>>): AddForm {
  const category = memory.category && categories[memory.category] ? memory.category : ''
  return {
    autoTMM: read(prefs, 'auto_tmm_enabled', false),
    savePath: manualSavePath(prefs, categories, category),
    useDownloadPath: read(prefs, 'temp_path_enabled', false),
    downloadPath: read(prefs, 'temp_path', ''),
    category,
    tags: [],
    rename: '',
    contentLayout: oneOf(CONTENT_LAYOUTS, read(prefs, 'torrent_content_layout', 'Original'), 'Original'),
    stopCondition: oneOf(STOP_CONDITIONS, read(prefs, 'torrent_stop_condition', 'None'), 'None'),
    start: !addsStopped(prefs),
    skipChecking: false,
    sequential: memory.sequential,
    firstLast: memory.firstLast,
    topOfQueue: read(prefs, 'add_to_top_of_queue', false),
    dlLimit: '',
    upLimit: '',
    share: defaultShareForm(),
  }
}

export type AddError = 'dl_limit' | 'ul_limit' | ShareError | 'nothing'

/** The form and what to add → torrents/add's options; names the first field that is not valid. */
export function toAddOptions(form: AddForm, what: { urls: readonly string[]; files: readonly File[] }): { options: AddOptions } | { error: AddError } {
  const count = what.urls.length + what.files.length
  if (count === 0) return { error: 'nothing' }
  const dl = parseKiBField(form.dlLimit)
  if (dl === null) return { error: 'dl_limit' }
  const ul = parseKiBField(form.upLimit)
  if (ul === null) return { error: 'ul_limit' }
  const share = shareLimitsOf(form.share)
  if ('error' in share) return { error: share.error }

  const o: AddOptions = {
    autoTMM: form.autoTMM,
    category: form.category || undefined,
    tags: form.tags.length ? [...form.tags] : undefined,
    contentLayout: form.contentLayout,
    stopped: !form.start,
    skip_checking: form.skipChecking,
    sequentialDownload: form.sequential,
    firstLastPiecePrio: form.firstLast,
    addToTopOfQueue: form.topOfQueue,
  }
  if (what.urls.length) o.urls = what.urls.join('\n')
  if (what.files.length) o.torrents = [...what.files]
  // Under automatic management the server picks the paths from the category; sending one would switch it off.
  if (!form.autoTMM) {
    if (form.savePath.trim()) o.savepath = form.savePath.trim()
    o.useDownloadPath = form.useDownloadPath
    if (form.useDownloadPath && form.downloadPath.trim()) o.downloadPath = form.downloadPath.trim()
  }
  // A stop condition only means something for a torrent that is started.
  if (form.start) o.stopCondition = form.stopCondition
  if (count === 1 && form.rename.trim()) o.rename = form.rename.trim()
  if (dl > 0) o.dlLimit = dl
  if (ul > 0) o.upLimit = ul
  if (form.share.mode !== 'global') {
    o.ratioLimit = share.ratioLimit
    o.seedingTimeLimit = share.seedingTimeLimit
    o.inactiveSeedingTimeLimit = share.inactiveSeedingTimeLimit
  }
  // The action and mode (shown on API 2.12+ / 2.15.3+ only, else left at "Default") apply to whichever limits are in
  // force, global ones included; with no limit at all nothing can reach them.
  if (form.share.mode !== 'unlimited') {
    if (share.action !== 'Default') o.shareLimitAction = share.action
    if (share.limitsMode !== 'Default') o.shareLimitsMode = share.limitsMode
  }
  return { options: o }
}

/** torrents/add's answer, read. The counts come from Web API 2.14+ only. */
export interface AddResult {
  /** Anything added or on its way. */
  ok: boolean
  added?: number
  /** Not added: already in the list, or not a torrent. */
  failed?: number
  /** Links whose .torrent the server is still fetching (answered 202): added once it has them. */
  pending?: number
}

/**
 * torrents/add's answer: "Ok." when anything was added, "Fails." when nothing was (duplicates, bad links). Since Web API
 * 2.14 the server answers JSON counts instead (409 when nothing was added, 202 while some are pending); nothing added and
 * nothing pending is a failure there too.
 */
export function parseAddResult(text: string): AddResult {
  const s = text.trim()
  if (s === 'Fails.') return { ok: false }
  if (s.startsWith('{')) {
    try {
      const j = JSON.parse(s) as Record<string, unknown>
      const num = (k: string) => (typeof j[k] === 'number' && (j[k] as number) > 0 ? Math.floor(j[k] as number) : 0)
      if ('success_count' in j || 'failure_count' in j || 'pending_count' in j) {
        const added = num('success_count')
        const pending = num('pending_count')
        return { ok: added + pending > 0, added, failed: num('failure_count'), pending }
      }
    } catch {
      // not JSON after all: an old server's text
    }
  }
  return { ok: true }
}

/** What an add did, for the message after it. */
export interface AddOutcome {
  added: number
  failed: number
  pending: number
}

/** The outcome of a successful add of `sent` torrents; servers before 2.14 say only "Ok.", taken as all of them added. */
export const addOutcome = (res: AddResult, sent: number): AddOutcome =>
  res.added === undefined ? { added: sent, failed: 0, pending: 0 } : { added: res.added, failed: res.failed ?? 0, pending: res.pending ?? 0 }

/**
 * The message after an add: how many were added, how many the server is still fetching (they appear later), and how
 * many it refused. A plain success when all went in; information when some did not (yet).
 */
export function addOutcomeMessage(o: AddOutcome): { text: string; tone: 'success' | 'info' } {
  let text = o.added > 0 ? t('actions.added', { n: o.added }) : t('actions.add_pending', { n: o.pending })
  if (o.added > 0 && o.pending > 0) text += t('actions.add_and_pending', { n: o.pending })
  if (o.failed > 0) text += t('actions.add_and_failed', { n: o.failed })
  return { text, tone: o.failed > 0 || o.pending > 0 ? 'info' : 'success' }
}
