// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { episodeOf, matchesEpisodeFilter, normalizeRule, ruleMatches } from '../../mock/rss'

const rule = (over: Record<string, unknown>) => normalizeRule(over)

describe('RSS rule matching', () => {
  it('needs every wildcard token of one "|" alternative, case-insensitively', () => {
    const r = rule({ mustContain: 'ubuntu desktop*amd64|fedora kde' })
    expect(ruleMatches(r, 'Ubuntu-24.10-Desktop-AMD64.iso')).toBe(true)
    expect(ruleMatches(r, 'Fedora-KDE-Live-x86_64-41.iso')).toBe(true)
    expect(ruleMatches(r, 'ubuntu-24.10-server-amd64.iso')).toBe(false)
    expect(ruleMatches(rule({ mustContain: 'D.O.?.' }), 'D.O.A. (1950)')).toBe(true)
  })

  it('rejects anything matching "must not contain"', () => {
    const r = rule({ mustContain: 'linuxmint', mustNotContain: 'beta|rc' })
    expect(ruleMatches(r, 'linuxmint-22-cinnamon-64bit.iso')).toBe(true)
    expect(ruleMatches(r, 'linuxmint-22.1-beta-cinnamon-64bit.iso')).toBe(false)
  })

  it('uses whole regular expressions in regex mode', () => {
    const r = rule({ useRegex: true, mustContain: 'ubuntu-\\d+\\.\\d+-desktop', mustNotContain: 'beta|rc' })
    expect(ruleMatches(r, 'ubuntu-24.10-desktop-amd64.iso')).toBe(true)
    expect(ruleMatches(r, 'ubuntu-25.04-beta-desktop-amd64.iso')).toBe(false)
    expect(ruleMatches(rule({ useRegex: true, mustContain: '(' }), 'anything')).toBe(false)
  })

  it('reads episode numbers and applies episode filters', () => {
    expect(episodeOf('Pioneer One S01E05')).toEqual({ season: 1, episode: 5 })
    expect(episodeOf('Show 2x07 720p')).toEqual({ season: 2, episode: 7 })
    expect(episodeOf('ubuntu-24.10.iso')).toBeNull()
    expect(matchesEpisodeFilter('Show S01E02', '1x2;')).toBe(true)
    expect(matchesEpisodeFilter('Show S01E03', '1x2;')).toBe(false)
    expect(matchesEpisodeFilter('Show S01E09', '1x2;8-15;')).toBe(true)
    expect(matchesEpisodeFilter('Show S01E30', '1x20-;')).toBe(true)
    expect(matchesEpisodeFilter('Show S02E01', '1x1-;2x-;')).toBe(true)
    expect(matchesEpisodeFilter('Show S03E01', '1x1-;2x-;')).toBe(false)
    expect(matchesEpisodeFilter('No episode here', '1x1-;')).toBe(false)
    expect(matchesEpisodeFilter('anything', '')).toBe(true)
  })

  it('skips episodes the smart filter has seen', () => {
    const r = rule({ mustContain: 'Caminandes', smartFilter: true, previouslyMatchedEpisodes: ['1x1'] })
    expect(ruleMatches(r, 'Caminandes S01E01 Llama Drama')).toBe(false)
    expect(ruleMatches(r, 'Caminandes S01E02 Gran Dillama')).toBe(true)
  })

  it('normalises rules: defaults, torrentParams and the legacy fields in step', () => {
    const legacy = rule({ savePath: '/x', assignedCategory: 'Movies', addPaused: true })
    expect(legacy.torrentParams).toMatchObject({ save_path: '/x', category: 'Movies', stopped: true })
    expect(legacy).toMatchObject({ enabled: true, useRegex: false, affectedFeeds: [], ignoreDays: 0, savePath: '/x', assignedCategory: 'Movies', addPaused: true })
    const modern = rule({ torrentParams: { category: 'Linux', stopped: false, content_layout: 'Subfolder' } })
    expect(modern).toMatchObject({ assignedCategory: 'Linux', addPaused: false, torrentContentLayout: 'Subfolder' })
    expect(modern.torrentParams.ratio_limit).toBe(-2)
  })
})
