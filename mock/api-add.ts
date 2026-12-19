/**
 * torrents/add: links (magnets, bare info-hashes, http(s) URLs; one per line) and uploaded .torrent files, from a
 * url-encoded or multipart body, with the add options; 415 for a file that is not a torrent. Before Web API 2.14 the
 * answer is "Ok." when anything was added and "Fails." otherwise. Since, as TorrentsController::addAction: JSON
 * {success_count, failure_count, pending_count, added_torrent_ids} — 202 while some are pending (URLs still being
 * downloaded: their info-hash is not known yet), 409 when nothing was added and nothing is pending.
 */
import { conflict, HttpError, json, text, type Params } from './http'
import type { ShareLimitAction, ShareLimitsMode } from './model'
import { action, type Ctx } from './route'
import type { AddOptions } from './state'
import { API_ADD_RESULT, API_SEED_MODE, API_SHARE_ACTION, API_SHARE_MODE, atLeast, type ApiProfile } from './version'

const LAYOUTS = new Set(['Original', 'Subfolder', 'NoSubfolder'])
const ACTIONS: readonly ShareLimitAction[] = ['Default', 'Stop', 'Remove', 'RemoveWithContent', 'EnableSuperSeeding']
const MODES: readonly ShareLimitsMode[] = ['Default', 'MatchAny', 'MatchAll']

/** Utils::String::toEnum: the named value, or `fallback` for anything else (missing, misspelt). */
export function toEnum<T extends string>(values: readonly T[], v: string | undefined, fallback: T): T {
  return values.find((x) => x === v) ?? fallback
}

export const shareLimitActionOf = (v: string | undefined): ShareLimitAction => toEnum(ACTIONS, v, 'Default')
export const shareLimitsModeOf = (v: string | undefined): ShareLimitsMode => toEnum(MODES, v, 'Default')

/**
 * The add options as qBittorrent reads them, limits in bytes/s. 4.x reads `paused` (and the old `root_folder`), 5.0
 * only `stopped`; a content layout it does not know becomes "Original". 5.3 (2.16) reads `seedMode` and no longer
 * `skip_checking`; the share limit action (2.12) and mode (2.15.3) fall back to "Default".
 */
export function addOptions(p: Params, profile: ApiProfile): AddOptions {
  const legacy = profile.legacy
  const str = (k: string) => {
    const v = p.get(k)?.trim()
    return v ? v : undefined
  }
  const layout = str('contentLayout')
  const root = legacy ? p.bool('root_folder') : undefined
  const tags = p.list('tags', ',')
  return {
    savePath: str('savepath'),
    downloadPath: str('downloadPath'),
    useDownloadPath: p.bool('useDownloadPath'),
    category: str('category'),
    tags: tags.length ? tags : undefined,
    stopped: p.bool(legacy ? 'paused' : 'stopped'),
    skipChecking: p.bool(atLeast(profile, API_SEED_MODE) ? 'seedMode' : 'skip_checking'),
    contentLayout: layout ? (LAYOUTS.has(layout) ? layout : 'Original') : root === undefined ? undefined : root ? 'Subfolder' : 'NoSubfolder',
    rename: str('rename'),
    upLimit: p.num('upLimit'),
    dlLimit: p.num('dlLimit'),
    ratioLimit: p.num('ratioLimit'),
    seedingTimeLimit: p.num('seedingTimeLimit'),
    inactiveSeedingTimeLimit: p.num('inactiveSeedingTimeLimit'),
    shareLimitAction: atLeast(profile, API_SHARE_ACTION) ? shareLimitActionOf(p.get('shareLimitAction')) : undefined,
    shareLimitsMode: atLeast(profile, API_SHARE_MODE) ? shareLimitsModeOf(p.get('shareLimitsMode')) : undefined,
    autoTmm: p.bool('autoTMM'),
    seqDl: p.bool('sequentialDownload'),
    firstLastPiecePrio: p.bool('firstLastPiecePrio'),
    addToTopOfQueue: p.bool('addToTopOfQueue'),
    stopCondition: str('stopCondition'),
  }
}

/** A link whose torrent has to be downloaded first (its info-hash is unknown until then). */
const isDownload = (link: string): boolean => /^(https?|ftp):/i.test(link)

function add(c: Ctx) {
  const o = addOptions(c.p, c.w.profile)
  const added: string[] = []
  let failed = 0
  let pending = 0
  for (const line of (c.p.get('urls') ?? '').split(/\r?\n/)) {
    const link = line.trim()
    if (!link) continue
    const r = c.w.addFromLink(link, c.now, o)
    // A URL is accepted once its download starts, even if it then turns out to be a duplicate: it is pending.
    if (isDownload(link) && r.result !== 'invalid') pending++
    else if (r.result === 'added') added.push(r.hash)
    else failed++
  }
  for (const f of c.files) {
    let r
    try {
      r = c.w.addFromFile(f.data, f.filename, c.now, o)
    } catch {
      throw new HttpError(415, `Error: '${f.filename}' is not a valid torrent file.`)
    }
    if (r.result === 'added') added.push(r.hash)
    else failed++
  }
  if (!atLeast(c.w.profile, API_ADD_RESULT)) return text(added.length || pending ? 'Ok.' : 'Fails.')
  if (!added.length && !pending) throw conflict('Conflict')
  return json({ success_count: added.length, failure_count: failed, pending_count: pending, added_torrent_ids: added }, pending ? 202 : 200)
}

export const addRoute = action(add)
