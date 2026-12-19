import { batch, createSignal } from 'solid-js'
import { zh } from './zh-CN'
import { readJSON, writeJSON } from '~/lib/storage'

export type Locale = 'zh-CN' | 'en'
export type DictKey = keyof typeof zh

const KEY = 'qbw.locale'

export function detectLocale(navLang: string, saved: string | null): Locale {
  if (saved === 'zh-CN' || saved === 'en') return saved
  return navLang.toLowerCase().startsWith('zh') ? 'zh-CN' : 'en'
}

const initial = detectLocale(
  typeof navigator === 'undefined' ? 'en' : navigator.language,
  readJSON<string | null>(KEY, null),
)
const [locale, setLocaleSignal] = createSignal<Locale>(initial)
const [dict, setDict] = createSignal<Record<string, string>>(zh)
export { locale }

const activeDicts = new Set<(l: Locale) => Promise<void>>()
let localeSeq = 0
let desiredLocale: Locale = initial

async function load(l: Locale): Promise<Record<string, string>> {
  return l === 'zh-CN' ? zh : (await import('./en')).en
}

export async function setLocale(l: Locale): Promise<void> {
  const seq = ++localeSeq
  desiredLocale = l
  const awaited = new Set<(loc: Locale) => Promise<void>>()
  const initialDicts = [...activeDicts]
  for (const fn of initialDicts) awaited.add(fn)
  const [d] = await Promise.all([load(l), Promise.allSettled(initialDicts.map((fn) => fn(l)))])
  while (seq === localeSeq) {
    const added = [...activeDicts].filter((fn) => !awaited.has(fn))
    if (added.length === 0) break
    for (const fn of added) awaited.add(fn)
    await Promise.allSettled(added.map((fn) => fn(l)))
  }
  if (seq !== localeSeq) return
  batch(() => {
    setDict(d)
    setLocaleSignal(l)
  })
  writeJSON(KEY, l)
  if (typeof document !== 'undefined') document.documentElement.lang = l
}

type Params = Record<string, string | number>

/** `{n|one|other}` (a form may hold `{n}`): English says "1 item" but "2 items"; Chinese strings have no such forms. */
const PLURAL = /\{(\w+)\|((?:[^{}|]|\{\w+\})*)\|((?:[^{}|]|\{\w+\})*)\}/g
const rules = new Map<string, Intl.PluralRules>()
function plurals(s: string, params: Params, l: Locale = locale()): string {
  if (!s.includes('|')) return s
  const pr = rules.get(l) ?? rules.set(l, new Intl.PluralRules(l)).get(l)!
  return s.replace(PLURAL, (m, k: string, one: string, other: string) => (k in params ? (pr.select(Number(params[k])) === 'one' ? one : other) : m))
}

function format(s: string, params?: Params, l: Locale = locale()): string {
  return params ? plurals(s, params, l).replace(/\{(\w+)\}/g, (m, k: string) => (k in params ? String(params[k]) : m)) : s
}

/** The string for `key` with its plural forms chosen for `params` and its `{name}` placeholders left in (for callers that style the values). */
export function template(key: DictKey, params: Params): string {
  const s = dict()[key]
  return s === undefined ? key : plurals(s, params)
}

export function t(key: DictKey, params?: Params): string {
  const s = dict()[key]
  return s === undefined ? key : format(s, params)
}

export interface LazyDict<K extends string> {
  ensure(l?: Locale): Promise<void>
  t(key: K, params?: Record<string, string | number>): string
  has(key: string): key is K
}

export function createLazyDict<K extends string>(loaders: Record<Locale, () => Promise<Record<K, string>>>): LazyDict<K> {
  const [loaded, setLoaded] = createSignal<Partial<Record<Locale, Record<K, string>>>>({})
  const inflight = new Map<Locale, Promise<void>>()

  const loadLocale = (l: Locale): Promise<void> => {
    if (loaded()[l]) return Promise.resolve()
    let p = inflight.get(l)
    if (!p) {
      p = loaders[l]()
        .then((d) => {
          setLoaded((prev) => ({ ...prev, [l]: d }))
        })
        .finally(() => {
          inflight.delete(l)
        })
      inflight.set(l, p)
    }
    return p
  }

  const pick = (): [Locale, Record<K, string>] | undefined => {
    const m = loaded()
    const cur = locale()
    if (m[cur]) return [cur, m[cur]!]
    if (m['zh-CN']) return ['zh-CN', m['zh-CN']!]
    if (m.en) return ['en', m.en!]
    return undefined
  }

  return {
    ensure(l: Locale = desiredLocale): Promise<void> {
      activeDicts.add(loadLocale)
      if (l !== desiredLocale) void loadLocale(desiredLocale).catch(() => {})
      return loadLocale(l)
    },
    t(key: K, params?: Params): string {
      const hit = pick()
      const s = hit?.[1][key]
      return s === undefined ? key : format(s, params, hit![0])
    },
    has(key: string): key is K {
      const m = pick()?.[1]
      return !!m && Object.prototype.hasOwnProperty.call(m, key)
    },
  }
}

/** Load the detected locale's dictionary before first render. */
export function initI18n(): Promise<void> {
  return setLocale(initial)
}
