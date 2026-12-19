import type { RssRule } from '~/api/types'
import type { Route } from '~/state/router'

/**
 * The editable part of an auto-download rule, and its round trip to qBittorrent's rule definition. Servers since 4.6
 * read the add options from `torrentParams` and ignore the older top-level fields when it is present; older ones know
 * only those. A save writes both, so the rule means the same on either.
 */
export type AddStopped = 'default' | 'yes' | 'no'
export type ContentLayout = 'default' | 'Original' | 'Subfolder' | 'NoSubfolder'

export interface RuleForm {
  mustContain: string
  mustNotContain: string
  useRegex: boolean
  episodeFilter: string
  smartFilter: boolean
  /** Feed URLs, sorted (so two forms compare equal whatever order the feeds were ticked in). */
  affectedFeeds: string[]
  ignoreDays: number
  category: string
  tags: string[]
  /** "保存到其他目录": the save path below is used. */
  useSavePath: boolean
  savePath: string
  addStopped: AddStopped
  contentLayout: ContentLayout
}

const LAYOUTS: readonly ContentLayout[] = ['Original', 'Subfolder', 'NoSubfolder']

type Params = Record<string, unknown>

const str = (v: unknown): string => (typeof v === 'string' ? v : '')
const strList = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [])
const sortedUnique = (xs: readonly string[]): string[] => [...new Set(xs)].sort()

function toStopped(v: unknown): AddStopped {
  return v === true ? 'yes' : v === false ? 'no' : 'default'
}

function toLayout(v: unknown): ContentLayout {
  return typeof v === 'string' && (LAYOUTS as readonly string[]).includes(v) ? (v as ContentLayout) : 'default'
}

/** The form for a rule as the server keeps it: `torrentParams` when it has them, the older fields otherwise. */
export function ruleToForm(rule: Partial<RssRule>): RuleForm {
  const tp: Params | undefined = rule.torrentParams && typeof rule.torrentParams === 'object' ? rule.torrentParams : undefined
  const savePath = tp ? str(tp.save_path) : str(rule.savePath)
  // 4.6 wrote "stopped"; a few builds in between "paused".
  const stopped = tp ? (tp.stopped ?? tp.paused) : rule.addPaused
  return {
    mustContain: rule.mustContain ?? '',
    mustNotContain: rule.mustNotContain ?? '',
    useRegex: !!rule.useRegex,
    episodeFilter: rule.episodeFilter ?? '',
    smartFilter: !!rule.smartFilter,
    affectedFeeds: sortedUnique(strList(rule.affectedFeeds)),
    ignoreDays: Number.isFinite(rule.ignoreDays) ? Math.max(0, Math.trunc(rule.ignoreDays!)) : 0,
    category: tp ? str(tp.category) : str(rule.assignedCategory),
    tags: tp ? strList(tp.tags) : [],
    useSavePath: savePath !== '',
    savePath,
    addStopped: toStopped(stopped),
    contentLayout: toLayout(tp ? tp.content_layout : rule.torrentContentLayout),
  }
}

/** A new rule's starting point (qBittorrent's own defaults). */
export const emptyRule = (): Partial<RssRule> => ({
  enabled: true,
  useRegex: false,
  mustContain: '',
  mustNotContain: '',
  episodeFilter: '',
  affectedFeeds: [],
  ignoreDays: 0,
  smartFilter: false,
  previouslyMatchedEpisodes: [],
})

/**
 * The definition to send for `form` over the rule as saved: what the form does not edit (enabled, priority, last match,
 * the episodes already matched, add options it has no field for) is kept.
 */
export function formToRule(form: RuleForm, saved: Partial<RssRule>): Partial<RssRule> {
  const savePath = form.useSavePath ? form.savePath.trim() : ''
  const tp: Params = { ...(saved.torrentParams ?? {}) }
  const hadPath = ruleToForm(saved).savePath !== ''
  delete tp.paused
  tp.category = form.category
  tp.tags = [...form.tags]
  tp.save_path = savePath
  // A path of its own means the torrent is not placed by its category (automatic management off), as qBittorrent does.
  // Dropping the path drops that override with it; a mode chosen otherwise (the desktop editor has a field for it) stays.
  if (savePath) tp.use_auto_tmm = false
  else if (hadPath && tp.use_auto_tmm === false) delete tp.use_auto_tmm
  if (form.addStopped === 'default') delete tp.stopped
  else tp.stopped = form.addStopped === 'yes'
  if (form.contentLayout === 'default') delete tp.content_layout
  else tp.content_layout = form.contentLayout

  return {
    ...saved,
    enabled: saved.enabled ?? true,
    mustContain: form.mustContain,
    mustNotContain: form.mustNotContain,
    useRegex: form.useRegex,
    episodeFilter: form.episodeFilter.trim(),
    smartFilter: form.smartFilter,
    affectedFeeds: [...form.affectedFeeds],
    ignoreDays: Math.max(0, Math.trunc(form.ignoreDays) || 0),
    torrentParams: tp,
    savePath,
    assignedCategory: form.category,
    addPaused: form.addStopped === 'default' ? null : form.addStopped === 'yes',
    torrentContentLayout: form.contentLayout === 'default' ? null : form.contentLayout,
  }
}

export function formsEqual(a: RuleForm, b: RuleForm): boolean {
  const keys = Object.keys(a) as (keyof RuleForm)[]
  return keys.every((k) => {
    const x = a[k]
    const y = b[k]
    if (Array.isArray(x) && Array.isArray(y)) return x.length === y.length && x.every((v, i) => v === y[i])
    return x === y
  })
}

/**
 * qBittorrent's episode filter: a season, "x", then episodes or ranges each ending in ";" ("1x2;8-15;5;30-;").
 * Empty means no filter.
 */
export function validEpisodeFilter(s: string): boolean {
  const v = s.trim()
  return v === '' || /^\d{1,4}x(\d{1,4}(-(\d{1,4})?)?;)+$/i.test(v)
}

/**
 * Whether a must-contain / must-not-contain regex compiles here. qBittorrent uses PCRE, which accepts a little more
 * (inline flags such as (?i)), so this only warns. Wildcard mode accepts anything.
 */
export function regexProblem(pattern: string): string | null {
  if (!pattern) return null
  try {
    new RegExp(pattern)
    return null
  } catch (e) {
    return e instanceof Error ? e.message : String(e)
  }
}

/** Rule names: not empty; qBittorrent keeps them as they are typed. */
export const validRuleName = (name: string): boolean => name.trim() !== ''

/** Whole days since the rule last matched, or null when it never has (or the date cannot be read). */
export function daysSince(lastMatch: string | undefined, now: number): number | null {
  if (!lastMatch) return null
  const t = Date.parse(lastMatch)
  if (!Number.isFinite(t)) return null
  return Math.max(0, Math.floor((now - t) / 86_400_000))
}

/** Rule names in a stable, human order. */
export const sortRuleNames = (names: readonly string[]): string[] =>
  [...names].sort((a, b) => a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' }) || (a < b ? -1 : a > b ? 1 : 0))

/** A move to `to` keeps the rules view mounted (#/rss/rules, whatever pane the query names). */
export const keepsRulesView = (to: Pick<Route, 'name' | 'sub'>): boolean => to.name === 'rss' && to.sub.split('/')[0] === 'rules'
