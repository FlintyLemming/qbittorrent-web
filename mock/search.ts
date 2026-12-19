/**
 * search/*: installed plugins, and search jobs that "run" for a few seconds while results trickle in. Results are
 * made up from the pattern: real open-content names that contain it first, then plausible variants.
 */
import { badRequest, conflict, json, notFound, ok } from './http'
import { fnv1a, mulberry32, pick, randInt } from './random'
import { action, reader, type Ctx, type Routes } from './route'
import { atLeast } from './version'

export const CATEGORY_NAMES: Record<string, string> = {
  all: 'All categories',
  anime: 'Anime',
  books: 'Books',
  games: 'Games',
  movies: 'Movies',
  music: 'Music',
  pictures: 'Pictures',
  software: 'Software',
  tv: 'TV shows',
}

export interface Plugin {
  name: string
  fullName: string
  url: string
  version: string
  enabled: boolean
  categories: string[]
  /** The version updatePlugins brings it to. */
  latest: string
}

export interface SearchResult {
  descrLink: string
  engineName: string
  fileName: string
  fileSize: number
  fileUrl: string
  nbLeechers: number
  nbSeeders: number
  pubDate: number
  siteUrl: string
}

export interface Job {
  id: number
  pattern: string
  category: string
  /** The plugins it searches with (names). */
  plugins: string[]
  startedAt: number
  duration: number
  stoppedAt: number | null
  results: SearchResult[]
}

const MAX_RUNNING = 5

const DISTROS: [string, string[], string[]][] = [
  ['ubuntu', ['22.04.5', '24.04.1', '24.10'], ['desktop-amd64', 'live-server-amd64', 'desktop-arm64']],
  ['debian', ['11.11.0', '12.7.0', '12.8.0'], ['amd64-netinst', 'amd64-DVD-1', 'arm64-netinst']],
  ['Fedora-Workstation-Live', ['39-1.5', '40-1.14', '41-1.4'], ['x86_64', 'aarch64']],
  ['linuxmint', ['21.3', '22'], ['cinnamon-64bit', 'mate-64bit', 'xfce-64bit']],
  ['archlinux', ['2024.10.01', '2024.11.01', '2024.12.01'], ['x86_64']],
  ['kali-linux', ['2024.3', '2024.4'], ['installer-amd64', 'live-amd64', 'installer-arm64']],
  ['FreeBSD', ['13.4-RELEASE', '14.1-RELEASE', '14.2-RELEASE'], ['amd64-disc1', 'amd64-dvd1', 'arm64-aarch64-disc1']],
  ['openSUSE-Leap', ['15.5', '15.6'], ['DVD-x86_64-Media', 'NET-x86_64-Media']],
  ['Rocky', ['8.10', '9.4', '9.5'], ['x86_64-dvd', 'x86_64-minimal']],
  ['manjaro-kde', ['24.1.2', '24.2.1'], ['linux610', 'linux612']],
]

const FILMS = [
  'Night of the Living Dead (1968)',
  'Plan 9 from Outer Space (1959)',
  'His Girl Friday (1940)',
  'The General (1926)',
  'Nosferatu (1922)',
  'Charade (1963)',
  'Detour (1945)',
  'D.O.A. (1950)',
  'Carnival of Souls (1962)',
  'The Last Man on Earth (1964)',
  'House on Haunted Hill (1959)',
  'The Little Shop of Horrors (1960)',
  'Sherlock Jr. (1924)',
  'Metropolis (1927)',
  'Scarlet Street (1945)',
  'The Phantom of the Opera (1925)',
  'Big Buck Bunny (2008)',
  'Sintel (2010)',
  'Tears of Steel (2012)',
  'Elephants Dream (2006)',
  'Cosmos Laundromat (2015)',
  'Spring (2019)',
  'Charge (2022)',
  'Sita Sings the Blues (2008)',
]

const MUSIC = [
  'Nine Inch Nails - Ghosts I-IV (2008) [FLAC]',
  'Nine Inch Nails - The Slip (2008) [FLAC]',
  'Jonathan Coulton - Thing a Week (2006) [MP3]',
  'Kevin MacLeod - Royalty Free Music Collection [MP3]',
  'Grateful Dead Live at Cornell 1977-05-08 [FLAC]',
  'Musopen - Beethoven Symphonies (Public Domain) [FLAC]',
  'Free Music Archive - Electronic Sampler 2024',
]

const BOOKS = [
  'Project Gutenberg - Complete Works of Jane Austen [EPUB]',
  'Project Gutenberg - Sherlock Holmes Collection [EPUB]',
  'Project Gutenberg - Moby Dick by Herman Melville [EPUB]',
  'Standard Ebooks - Mark Twain Collection [EPUB]',
  'LibriVox - Pride and Prejudice Audiobook [MP3]',
]

const SUFFIXES: Record<string, string[]> = {
  software: ['x86_64 ISO', 'arm64 image', 'netinstall ISO', 'live USB image', 'source tarball', 'DVD ISO'],
  movies: ['(1080p, restored)', '(DVD rip, public domain)', '(4K remaster)', '[archive.org]', '(colorized)', '[subtitles]'],
  music: ['[FLAC]', '[MP3 320]', '[OGG]', '(live recording)', '(remastered)'],
  books: ['[EPUB]', '[PDF]', '(audiobook, LibriVox)', '(complete works)'],
  all: ['ISO', '[archive.org]', '(1080p)', '[FLAC]', 'dataset', 'collection'],
}

const GiB = 1024 ** 3

function titleCase(s: string): string {
  return s
    .trim()
    .split(/\s+/)
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(' ')
}

function corpus(plugin: Plugin, category: string): { name: string; cat: string }[] {
  const out: { name: string; cat: string }[] = []
  const want = (c: string) => category === 'all' || category === c
  if (plugin.name === 'linuxtracker' && want('software')) {
    for (const [base, versions, variants] of DISTROS) for (const v of versions) for (const x of variants) out.push({ name: `${base}-${v}-${x}.iso`, cat: 'software' })
  }
  if (plugin.name === 'archiveorg') {
    if (want('movies')) for (const n of FILMS) out.push({ name: n, cat: 'movies' })
    if (want('music')) for (const n of MUSIC) out.push({ name: n, cat: 'music' })
    if (want('books')) for (const n of BOOKS) out.push({ name: n, cat: 'books' })
  }
  return out
}

/** Every result a search will produce, in the order they arrive. */
export function makeResults(pattern: string, category: string, plugins: Plugin[], now: number): SearchResult[] {
  // A pattern with "zzz" finds nothing (to see the empty state).
  if (/zzz/i.test(pattern)) return []
  const rnd = mulberry32(fnv1a(pattern.toLowerCase() + '|' + category))
  const tokens = pattern.toLowerCase().split(/\s+/).filter(Boolean)
  const target = 40 + (fnv1a(pattern) % 36)
  const out: SearchResult[] = []
  const add = (plugin: Plugin, name: string, cat: string) => {
    const id = fnv1a(plugin.name + name).toString(16)
    const size = cat === 'software' ? (0.3 + rnd() * 10) * GiB : cat === 'movies' ? (0.4 + rnd() * 3.5) * GiB : (0.05 + rnd() * 2) * GiB
    const seeds = Math.floor(rnd() ** 3 * 2400)
    const slug = name.replace(/[^\w.-]+/g, '_')
    const archive = plugin.name === 'archiveorg'
    const fileUrl = archive
      ? `https://archive.org/download/${slug}/${slug}_archive.torrent`
      : plugin.name === 'linuxtracker'
        ? `https://linuxtracker.org/download.php?id=${id}&f=${encodeURIComponent(name)}.torrent`
        : `magnet:?xt=urn:btih:${(id + fnv1a(name).toString(16) + '0'.repeat(40)).slice(0, 40)}&dn=${encodeURIComponent(name)}`
    out.push({
      descrLink: archive ? `https://archive.org/details/${slug}` : `${plugin.url.replace(/\/+$/, '')}/details/${id}`,
      engineName: plugin.fullName,
      fileName: name,
      fileSize: Math.round(size),
      fileUrl,
      nbLeechers: Math.floor(seeds * rnd() * 0.3),
      nbSeeders: seeds,
      pubDate: Math.floor(now / 1000) - randInt(rnd, 3600, 900 * 86400),
      siteUrl: plugin.url,
    })
  }
  for (const plugin of plugins) {
    for (const item of corpus(plugin, category)) {
      const lower = item.name.toLowerCase()
      if (tokens.every((t) => lower.includes(t))) add(plugin, item.name, item.cat)
    }
  }
  const base = titleCase(pattern)
  const seen = new Set(out.map((r) => r.fileName))
  for (let i = 0; out.length < target && plugins.length && i < target * 4; i++) {
    const plugin = plugins[i % plugins.length]!
    const cats = plugin.categories.filter((c) => c !== 'all' && (category === 'all' || c === category))
    const cat = cats.length ? pick(rnd, cats) : 'all'
    const variant =
      cat === 'software'
        ? `${randInt(rnd, 1, 24)}.${randInt(rnd, 0, 12)}`
        : cat === 'movies' || cat === 'tv'
          ? `(${randInt(rnd, 1920, 2024)})`
          : cat === 'music'
            ? `Vol. ${randInt(rnd, 1, 9)}`
            : `${randInt(rnd, 2001, 2024)}`
    const name = `${base} ${variant} ${pick(rnd, SUFFIXES[cat] ?? SUFFIXES.all!)}`
    if (seen.has(name)) continue
    seen.add(name)
    add(plugin, name, cat)
  }
  // Interleave engines a little, as parallel plugins answer.
  return out.sort((a, b) => fnv1a(a.fileName + a.engineName) - fnv1a(b.fileName + b.engineName))
}

export class SearchState {
  readonly plugins: Plugin[] = [
    {
      name: 'linuxtracker',
      fullName: 'LinuxTracker',
      url: 'https://linuxtracker.org',
      version: '2.10',
      enabled: true,
      categories: ['all', 'software'],
      latest: '2.10',
    },
    {
      name: 'archiveorg',
      fullName: 'Internet Archive',
      url: 'https://archive.org',
      version: '1.4',
      enabled: true,
      categories: ['all', 'movies', 'music', 'books', 'software'],
      latest: '1.5',
    },
  ]
  readonly jobs = new Map<number, Job>()
  private nextId = 1

  constructor(readonly pythonMissing: boolean) {}

  running(job: Job, now: number): boolean {
    return job.stoppedAt === null && now < job.startedAt + job.duration
  }

  /** How many results have arrived (an ease-out curve over the run). */
  visible(job: Job, now: number): number {
    const at = job.stoppedAt ?? now
    const f = Math.min(1, Math.max(0, (at - job.startedAt) / job.duration))
    return Math.round(job.results.length * (1 - (1 - f) ** 2))
  }

  start(pattern: string, pluginNames: string[], category: string, now: number): Job {
    const plugins = this.plugins.filter((p) => pluginNames.includes(p.name) && (category === 'all' || p.categories.includes(category)))
    const id = this.nextId++
    const job: Job = {
      id,
      pattern,
      category,
      plugins: pluginNames,
      startedAt: now,
      duration: 3000 + (fnv1a(pattern) % 4000),
      stoppedAt: null,
      results: makeResults(pattern, category, plugins, now),
    }
    if (!plugins.length) job.stoppedAt = now
    this.jobs.set(id, job)
    return job
  }
}

// ---- Routes ----

function job(c: Ctx): Job {
  const id = c.p.needNum('id')
  const j = c.w.search.jobs.get(id)
  if (!j) throw notFound()
  return j
}

const statusOf = (c: Ctx, j: Job): 'Running' | 'Stopped' => (c.w.search.running(j, c.now) ? 'Running' : 'Stopped')

function noPython(c: Ctx): void {
  if (c.w.search.pythonMissing) throw conflict('Python must be installed to use the Search Engine.')
}

const pluginJson = (p: Plugin) => ({
  enabled: p.enabled,
  fullName: p.fullName,
  name: p.name,
  supportedCategories: p.categories.map((id) => ({ id, name: CATEGORY_NAMES[id] ?? id })),
  url: p.url,
  version: p.version,
})

export const searchRoutes: Routes = {
  'search/start': action((c) => {
    noPython(c)
    const pattern = c.p.need('pattern').trim()
    const category = c.p.need('category').trim() || 'all'
    const pluginsParam = c.p.need('plugins').trim()
    if (!pattern) throw badRequest('Search pattern is empty')
    const s = c.w.search
    if ([...s.jobs.values()].filter((j) => s.running(j, c.now)).length >= MAX_RUNNING)
      throw conflict(`Unable to create more than ${MAX_RUNNING} concurrent searches.`)
    const lower = pluginsParam.toLowerCase()
    const names =
      lower === 'all'
        ? s.plugins.map((p) => p.name)
        : lower === 'enabled' || lower === 'multi'
          ? s.plugins.filter((p) => p.enabled).map((p) => p.name)
          : pluginsParam.split('|').map((x) => x.trim())
    const j = s.start(pattern, names, category, c.now)
    for (const r of j.results) c.w.rememberLink(r.fileUrl, { name: r.fileName, size: r.fileSize })
    return json({ id: j.id })
  }),
  'search/stop': action((c) => {
    const j = job(c)
    if (c.w.search.running(j, c.now)) j.stoppedAt = c.now
    return ok()
  }),
  'search/status': reader((c) => {
    const s = c.w.search
    // An id of 0 (or none) means every job.
    const id = c.p.num('id') ?? 0
    const list = id === 0 ? [...s.jobs.values()] : [s.jobs.get(id)]
    if (list.some((j) => !j)) throw notFound()
    // 5.3 (Web API 2.16.1) also says what each job searches for.
    const more = atLeast(c.w.profile, '2.16.1')
    return json(
      list.map((j) => ({
        id: j!.id,
        status: statusOf(c, j!),
        ...(more ? { pattern: j!.pattern, category: j!.category, plugins: j!.plugins } : {}),
        total: s.visible(j!, c.now),
      })),
    )
  }),
  'search/results': reader((c) => {
    const j = job(c)
    const total = c.w.search.visible(j, c.now)
    let offset = c.p.num('offset') ?? 0
    const limit = c.p.num('limit') ?? 0
    if (offset < 0) offset = Math.max(0, total + offset)
    if (offset > total) throw conflict('Offset is out of range')
    const end = limit > 0 ? Math.min(total, offset + limit) : total
    const results = j.results.slice(offset, end).map((r) => {
      if (!c.w.profile.legacy) return r
      const { engineName: _e, pubDate: _p, ...older } = r
      return older
    })
    return json({ results, status: statusOf(c, j), total })
  }),
  'search/delete': action((c) => {
    const j = job(c)
    c.w.search.jobs.delete(j.id)
    return ok()
  }),
  'search/plugins': reader((c) => json(c.w.search.pythonMissing ? [] : c.w.search.plugins.map(pluginJson))),
  'search/installPlugin': action((c) => {
    noPython(c)
    for (const src of c.p.list('sources', '|')) {
      const m = /([\w-]+)\.py$/i.exec(src.split(/[?#]/)[0] ?? '')
      if (!m) continue
      const name = m[1]!.toLowerCase()
      const existing = c.w.search.plugins.find((p) => p.name === name)
      if (existing) {
        existing.version = existing.latest
        continue
      }
      let site = 'https://example.org'
      try {
        site = /^https?:/i.test(src) ? new URL(src).origin : site
      } catch {
        /* a local path */
      }
      c.w.search.plugins.push({
        name,
        fullName: titleCase(name.replace(/[_-]+/g, ' ')),
        url: site,
        version: '1.0',
        enabled: true,
        categories: ['all', 'movies', 'tv', 'music', 'software'],
        latest: '1.0',
      })
      c.w.logs.add(2, `Search plugin installed: "${name}"`, c.now)
    }
    return ok()
  }),
  'search/uninstallPlugin': action((c) => {
    const names = new Set(c.p.list('names', '|'))
    const list = c.w.search.plugins
    for (let i = list.length - 1; i >= 0; i--) if (names.has(list[i]!.name)) list.splice(i, 1)
    return ok()
  }),
  'search/enablePlugin': action((c) => {
    const names = new Set(c.p.list('names', '|'))
    const enable = c.p.needBool('enable')
    for (const p of c.w.search.plugins) if (names.has(p.name)) p.enabled = enable
    return ok()
  }),
  'search/updatePlugins': action((c) => {
    noPython(c)
    for (const p of c.w.search.plugins) {
      if (p.version !== p.latest) c.w.logs.add(2, `Search plugin "${p.name}" updated to version ${p.latest}`, c.now)
      p.version = p.latest
    }
    return ok()
  }),
  'search/downloadTorrent': action(
    (c) => {
      const url = c.p.need('torrentUrl')
      c.p.need('pluginName')
      c.w.addFromLink(url, c.now, {})
      return ok()
    },
    { since: '2.11.0' },
  ),
}
