/** Categories and tags: torrents/categories, createCategory, editCategory, removeCategories, tags, createTags, deleteTags. */
import { badRequest, conflict, json, notFound, ok, type Params } from './http'
import type { ShareLimitAction, ShareLimits, ShareLimitsMode } from './model'
import { prefBool } from './prefs'
import { action, reader, type Ctx, type Routes } from './route'
import { validCategoryName, validTag } from './select'
import type { World } from './state'
import { API_PEER_HOST_NAMES, API_SESSION_PAUSE, atLeast } from './version'
import { categoryJson } from './views'

const ACTIONS: readonly ShareLimitAction[] = ['Default', 'Stop', 'Remove', 'RemoveWithContent', 'EnableSuperSeeding']
const MODES: readonly ShareLimitsMode[] = ['Default', 'MatchAny', 'MatchAll']

/**
 * A category's share limits from createCategory / editCategory (5.3, applyShareLimitsParams): only the parameters
 * given, each checked — a ratio of -2, -1 or >= 0, times of -2 or more, a known action and mode — else 400.
 */
function shareLimitParams(p: Params): Partial<ShareLimits> {
  const bad = (name: string) => badRequest(`'${name}' parameter has invalid value`)
  const out: Partial<ShareLimits> = {}
  const ratio = p.get('ratioLimit')
  if (ratio !== undefined) {
    const n = ratio.trim() === '' ? NaN : Number(ratio)
    if (!Number.isFinite(n) || (n < 0 && n !== -2 && n !== -1)) throw bad('ratioLimit')
    out.ratioLimit = n
  }
  for (const key of ['seedingTimeLimit', 'inactiveSeedingTimeLimit'] as const) {
    const v = p.get(key)
    if (v === undefined) continue
    if (!/^\s*[+-]?\d+\s*$/.test(v) || Number(v) < -2) throw bad(key)
    out[key] = Number(v)
  }
  const mode = p.get('shareLimitsMode')
  if (mode !== undefined) {
    const m = MODES.find((x) => x === mode)
    if (!m) throw bad('shareLimitsMode')
    out.shareLimitsMode = m
  }
  const act = p.get('shareLimitAction')
  if (act !== undefined) {
    const a = ACTIONS.find((x) => x === act)
    if (!a) throw bad('shareLimitAction')
    out.shareLimitAction = a
  }
  return out
}

function editCategory(w: World, name: string, savePath: string, downloadPath: string | false | undefined, limits: Partial<ShareLimits> = {}): void {
  const cat = w.categories.get(name)!
  Object.assign(cat, limits)
  const pathChanged = cat.savePath !== savePath || cat.downloadPath !== downloadPath
  cat.savePath = savePath
  cat.downloadPath = downloadPath
  if (!pathChanged) return
  // "When Category Save Path changed": relocate its auto-managed torrents, or switch them to manual.
  const relocate = prefBool(w.prefs, 'category_changed_tmm_enabled')
  for (const t of w.torrents.values()) {
    if (!t.autoTmm || t.category !== name) continue
    if (relocate) w.relocateAuto(t)
    else t.autoTmm = false
  }
}

function categoryPaths(c: Ctx): { savePath: string; downloadPath: string | false | undefined } {
  const savePath = (c.p.get('savePath') ?? '').trim()
  const enabled = c.p.bool('downloadPathEnabled')
  const dp = (c.p.get('downloadPath') ?? '').trim()
  return { savePath, downloadPath: enabled === undefined ? undefined : enabled ? dp : false }
}

/**
 * editCategory of 5.3 (Web API 2.16.2): starts from the category's options and changes only what is given — savePath,
 * downloadPathEnabled ('' = back to the default behaviour) with downloadPath, and the share limits.
 */
function editCategory53(c: Ctx, name: string): void {
  const cat = c.w.categories.get(name)
  if (!cat) throw notFound('Category does not exist')
  const savePath = c.p.has('savePath') ? (c.p.get('savePath') ?? '').trim() : cat.savePath
  let downloadPath = cat.downloadPath
  const enabled = c.p.get('downloadPathEnabled')
  if (enabled !== undefined) {
    if (enabled.trim() === '') downloadPath = undefined
    else {
      const on = c.p.bool('downloadPathEnabled')
      downloadPath = on ? (c.p.get('downloadPath') ?? '').trim() : false
    }
  }
  editCategory(c.w, name, savePath, downloadPath, shareLimitParams(c.p))
}

export const categoryRoutes: Routes = {
  'torrents/categories': reader((c) => json(Object.fromEntries([...c.w.categories.keys()].map((name) => [name, categoryJson(c.w, name)])))),
  'torrents/tags': reader((c) => json([...c.w.tags].sort((a, b) => a.localeCompare(b)))),
  'torrents/createCategory': action((c) => {
    const name = c.p.need('category').trim()
    if (!name) throw badRequest('Category cannot be empty')
    if (!validCategoryName(name)) throw conflict('Incorrect category name')
    const { savePath, downloadPath } = categoryPaths(c)
    const limits = atLeast(c.w.profile, API_SESSION_PAUSE) ? shareLimitParams(c.p) : {}
    if (c.w.categories.has(name)) throw conflict('Unable to create category')
    c.w.ensureCategory(name, savePath, downloadPath, limits)
    return ok()
  }),
  'torrents/editCategory': action((c) => {
    const name = c.p.need('category').trim()
    if (!name) throw badRequest('Category cannot be empty')
    if (atLeast(c.w.profile, API_SESSION_PAUSE)) {
      editCategory53(c, name)
      return ok()
    }
    // Before 5.3 the save path is required and the options are replaced as a whole.
    c.p.need('savePath')
    if (!c.w.categories.has(name)) {
      if (atLeast(c.w.profile, API_PEER_HOST_NAMES)) throw notFound('Category does not exist')
      throw conflict('Unable to edit category')
    }
    const { savePath, downloadPath } = categoryPaths(c)
    editCategory(c.w, name, savePath, downloadPath)
    return ok()
  }),
  'torrents/removeCategories': action((c) => {
    const names = c.p.list('categories', /\r?\n/)
    const sub = c.w.subcategories()
    const gone = new Set<string>()
    for (const name of names) {
      for (const existing of c.w.categories.keys()) if (existing === name || (sub && existing.startsWith(name + '/'))) gone.add(existing)
    }
    for (const name of gone) c.w.categories.delete(name)
    for (const t of c.w.torrents.values()) if (gone.has(t.category)) t.category = ''
    return ok()
  }),
  'torrents/createTags': action((c) => {
    // Invalid names are skipped silently, as qBittorrent does.
    c.w.ensureTags(c.p.list('tags', ',').filter(validTag))
    return ok()
  }),
  'torrents/deleteTags': action((c) => {
    const tags = c.p.list('tags', ',')
    for (const tag of tags) {
      c.w.tags.delete(tag)
      for (const t of c.w.torrents.values()) t.tags.delete(tag)
    }
    return ok()
  }),
}
