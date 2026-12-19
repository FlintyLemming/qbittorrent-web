/**
 * torrents/add: links (magnets, bare info-hashes, http(s) URLs; one per line) and uploaded .torrent files, from a
 * url-encoded or multipart body, with the add options. "Ok." when anything was added, "Fails." otherwise, 415 for
 * a file that is not a torrent — as qBittorrent answers.
 */
import { HttpError, text, type Params } from './http'
import { action, type Ctx } from './route'
import type { AddOptions } from './state'

const LAYOUTS = new Set(['Original', 'Subfolder', 'NoSubfolder'])

/**
 * The add options as qBittorrent reads them, limits in bytes/s. 4.x reads `paused` (and the old `root_folder`), 5.0
 * only `stopped`; a content layout it does not know becomes "Original".
 */
export function addOptions(p: Params, legacy: boolean): AddOptions {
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
    skipChecking: p.bool('skip_checking'),
    contentLayout: layout ? (LAYOUTS.has(layout) ? layout : 'Original') : root === undefined ? undefined : root ? 'Subfolder' : 'NoSubfolder',
    rename: str('rename'),
    upLimit: p.num('upLimit'),
    dlLimit: p.num('dlLimit'),
    ratioLimit: p.num('ratioLimit'),
    seedingTimeLimit: p.num('seedingTimeLimit'),
    inactiveSeedingTimeLimit: p.num('inactiveSeedingTimeLimit'),
    autoTmm: p.bool('autoTMM'),
    seqDl: p.bool('sequentialDownload'),
    firstLastPiecePrio: p.bool('firstLastPiecePrio'),
    addToTopOfQueue: p.bool('addToTopOfQueue'),
    stopCondition: str('stopCondition'),
  }
}

function add(c: Ctx) {
  const o = addOptions(c.p, c.w.profile.legacy)
  let added = false
  for (const line of (c.p.get('urls') ?? '').split(/\r?\n/)) {
    const link = line.trim()
    if (!link) continue
    const r = c.w.addFromLink(link, c.now, o)
    // A URL counts as accepted once its download starts, even if it then turns out to be a duplicate.
    if (r === 'added' || (r === 'duplicate' && /^(https?|ftp):/i.test(link))) added = true
  }
  for (const f of c.files) {
    let r
    try {
      r = c.w.addFromFile(f.data, f.filename, c.now, o)
    } catch {
      throw new HttpError(415, `Error: '${f.filename}' is not a valid torrent file.`)
    }
    if (r === 'added') added = true
  }
  return text(added ? 'Ok.' : 'Fails.')
}

export const addRoute = action(add)
