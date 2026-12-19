import { describe, expect, it } from 'vitest'
import type { RssRule } from '~/api/types'
import {
  daysSince,
  emptyRule,
  formsEqual,
  formToRule,
  keepsRulesView,
  regexProblem,
  ruleToForm,
  sortRuleNames,
  validEpisodeFilter,
} from '~/pages/rss/rules'

const modern: RssRule = {
  enabled: true,
  priority: 0,
  useRegex: true,
  mustContain: 'Debian.*netinst',
  mustNotContain: 'beta',
  episodeFilter: '1x2;8-15;',
  affectedFeeds: ['https://b.example/rss', 'https://a.example/rss'],
  lastMatch: 'Tue, 10 Dec 2024 12:00:00 +0000',
  ignoreDays: 3,
  smartFilter: true,
  previouslyMatchedEpisodes: ['S01E02'],
  torrentParams: {
    category: 'Linux',
    tags: ['iso', 'debian'],
    save_path: '/data/iso',
    use_auto_tmm: false,
    stopped: true,
    content_layout: 'NoSubfolder',
    skip_checking: false,
    download_path: '/tmp/dl',
  },
  savePath: '',
  assignedCategory: '',
  addPaused: null,
  torrentContentLayout: null,
}

const legacy: RssRule = {
  enabled: false,
  useRegex: false,
  mustContain: 'ubuntu',
  mustNotContain: '',
  episodeFilter: '',
  affectedFeeds: ['https://a.example/rss'],
  lastMatch: '',
  ignoreDays: 0,
  smartFilter: false,
  previouslyMatchedEpisodes: [],
  savePath: '/old/path',
  assignedCategory: 'Old',
  addPaused: false,
  torrentContentLayout: 'Subfolder',
}

describe('ruleToForm', () => {
  it('reads torrentParams when present', () => {
    expect(ruleToForm(modern)).toEqual({
      mustContain: 'Debian.*netinst',
      mustNotContain: 'beta',
      useRegex: true,
      episodeFilter: '1x2;8-15;',
      smartFilter: true,
      affectedFeeds: ['https://a.example/rss', 'https://b.example/rss'],
      ignoreDays: 3,
      category: 'Linux',
      tags: ['iso', 'debian'],
      useSavePath: true,
      savePath: '/data/iso',
      addStopped: 'yes',
      contentLayout: 'NoSubfolder',
    })
  })

  it('falls back to the older fields', () => {
    expect(ruleToForm(legacy)).toMatchObject({
      category: 'Old',
      tags: [],
      useSavePath: true,
      savePath: '/old/path',
      addStopped: 'no',
      contentLayout: 'Subfolder',
    })
    expect(ruleToForm({ ...legacy, addPaused: null, torrentContentLayout: null, savePath: '' })).toMatchObject({
      addStopped: 'default',
      contentLayout: 'default',
      useSavePath: false,
    })
  })

  it('reads the "paused" spelling of a few 4.6 builds', () => {
    expect(ruleToForm({ ...modern, torrentParams: { paused: false } }).addStopped).toBe('no')
  })
})

describe('formToRule', () => {
  it('writes torrentParams and the older fields, keeping what the form does not edit', () => {
    const form = { ...ruleToForm(modern), category: 'ISO', tags: ['iso'], addStopped: 'no' as const, contentLayout: 'default' as const }
    const out = formToRule(form, modern)
    expect(out.torrentParams).toEqual({
      category: 'ISO',
      tags: ['iso'],
      save_path: '/data/iso',
      use_auto_tmm: false,
      stopped: false,
      skip_checking: false,
      download_path: '/tmp/dl',
    })
    expect(out).toMatchObject({
      enabled: true,
      priority: 0,
      lastMatch: modern.lastMatch,
      previouslyMatchedEpisodes: ['S01E02'],
      savePath: '/data/iso',
      assignedCategory: 'ISO',
      addPaused: false,
      torrentContentLayout: null,
      affectedFeeds: ['https://a.example/rss', 'https://b.example/rss'],
    })
  })

  it('drops the save path (and the TMM override) when "save elsewhere" is off', () => {
    const out = formToRule({ ...ruleToForm(modern), useSavePath: false, addStopped: 'default' }, modern)
    expect(out.torrentParams).not.toHaveProperty('use_auto_tmm')
    expect(out.torrentParams).not.toHaveProperty('stopped')
    expect(out.torrentParams!.save_path).toBe('')
    expect(out.savePath).toBe('')
    expect(out.addPaused).toBeNull()
  })

  it('keeps a management mode chosen elsewhere when there is no save path to explain it', () => {
    const auto = { ...modern, torrentParams: { ...modern.torrentParams, save_path: '', use_auto_tmm: true } }
    expect(formToRule(ruleToForm(auto), auto).torrentParams).toMatchObject({ use_auto_tmm: true, save_path: '' })
    const manual = { ...modern, torrentParams: { ...modern.torrentParams, save_path: '', use_auto_tmm: false } }
    expect(formToRule(ruleToForm(manual), manual).torrentParams).toMatchObject({ use_auto_tmm: false })
    // A path typed here turns automatic management off.
    expect(formToRule({ ...ruleToForm(auto), useSavePath: true, savePath: ' /x ' }, auto).torrentParams).toMatchObject({ use_auto_tmm: false, save_path: '/x' })
  })

  it('round-trips: the saved rule reads back as the same form', () => {
    for (const rule of [modern, legacy, emptyRule()]) {
      const form = ruleToForm(rule)
      expect(formsEqual(ruleToForm(formToRule(form, rule)), form)).toBe(true)
    }
  })

  it('upgrades a legacy rule to torrentParams', () => {
    const out = formToRule(ruleToForm(legacy), legacy)
    expect(out.torrentParams).toMatchObject({ category: 'Old', save_path: '/old/path', use_auto_tmm: false, stopped: false, content_layout: 'Subfolder' })
    expect(out.enabled).toBe(false)
  })
})

describe('helpers', () => {
  it('compares forms field by field', () => {
    const a = ruleToForm(modern)
    expect(formsEqual(a, { ...a, tags: [...a.tags] })).toBe(true)
    expect(formsEqual(a, { ...a, tags: ['iso'] })).toBe(false)
    expect(formsEqual(a, { ...a, ignoreDays: 4 })).toBe(false)
  })

  it('validates episode filters as qBittorrent does', () => {
    for (const ok of ['', '1x2;', '1x2;8-15;5;30-;', '12x1-;', ' 1x25-40; ']) expect(validEpisodeFilter(ok)).toBe(true)
    for (const bad of ['1x2', 'x2;', '1x;', '0x', 'S01E02', '1x2;;']) expect(validEpisodeFilter(bad)).toBe(false)
  })

  it('warns about regexes this browser cannot compile', () => {
    expect(regexProblem('')).toBeNull()
    expect(regexProblem('a.*b')).toBeNull()
    expect(regexProblem('(unclosed')).toEqual(expect.any(String))
  })

  it('counts days since the last match', () => {
    const now = Date.UTC(2024, 11, 13, 13)
    expect(daysSince('Tue, 10 Dec 2024 12:00:00 +0000', now)).toBe(3)
    expect(daysSince('', now)).toBeNull()
    expect(daysSince('never', now)).toBeNull()
  })

  it('tells moves that keep the rules view from those that leave it', () => {
    expect(keepsRulesView({ name: 'rss', sub: 'rules' })).toBe(true)
    expect(keepsRulesView({ name: 'rss', sub: 'rules/x' })).toBe(true)
    expect(keepsRulesView({ name: 'rss', sub: '' })).toBe(false)
    expect(keepsRulesView({ name: 'settings', sub: 'rules' })).toBe(false)
  })

  it('sorts rule names naturally', () => {
    expect(sortRuleNames(['b10', 'B2', 'a'])).toEqual(['a', 'B2', 'b10'])
  })
})
