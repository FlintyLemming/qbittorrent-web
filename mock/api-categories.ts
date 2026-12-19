/** Categories and tags: torrents/categories, createCategory, editCategory, removeCategories, tags, createTags, deleteTags. */
import { badRequest, conflict, json, ok } from './http'
import { prefBool } from './prefs'
import { action, reader, type Ctx, type Routes } from './route'
import { validCategoryName, validTag } from './select'
import type { World } from './state'
import { categoryJson } from './views'

function editCategory(w: World, name: string, savePath: string, downloadPath: string | false | undefined): void {
  const cat = w.categories.get(name)!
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

export const categoryRoutes: Routes = {
  'torrents/categories': reader((c) => json(Object.fromEntries([...c.w.categories.keys()].map((name) => [name, categoryJson(c.w, name)])))),
  'torrents/tags': reader((c) => json([...c.w.tags].sort((a, b) => a.localeCompare(b)))),
  'torrents/createCategory': action((c) => {
    const name = c.p.need('category').trim()
    if (!name) throw badRequest('Category cannot be empty')
    if (!validCategoryName(name)) throw conflict('Incorrect category name')
    if (c.w.categories.has(name)) throw conflict('Unable to create category')
    const { savePath, downloadPath } = categoryPaths(c)
    c.w.ensureCategory(name, savePath, downloadPath)
    return ok()
  }),
  'torrents/editCategory': action((c) => {
    const name = c.p.need('category').trim()
    if (!name) throw badRequest('Category cannot be empty')
    if (!c.w.categories.has(name)) throw conflict('Unable to edit category')
    const { savePath, downloadPath } = categoryPaths(c)
    editCategory(c.w, name, savePath, downloadPath)
    return ok()
  }),
  'torrents/removeCategories': action((c) => {
    const names = c.p.list('categories', /\r?\n/)
    const sub = prefBool(c.w.prefs, 'use_subcategories')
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
