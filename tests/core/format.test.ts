import { describe, expect, it } from 'vitest'
import { formatDuration, formatEta, formatPercent, formatRatio, formatSize, formatSpeed, parseSize } from '~/lib/format'
import { matchesStatus, normalizeState, trackerHost } from '~/lib/torrent'

describe('format', () => {
  it('sizes in IEC units', () => {
    expect(formatSize(0)).toBe('0 B')
    expect(formatSize(1023)).toBe('1023 B')
    expect(formatSize(1536)).toBe('1.5 KiB')
    expect(formatSize(5 * 1024 ** 3)).toBe('5.00 GiB')
    expect(formatSize(-1)).toBe('—')
    expect(formatSpeed(2048)).toBe('2.0 KiB/s')
  })
  it('ETA, ratio, percent', () => {
    expect(formatEta(8640000)).toBe('∞')
    expect(formatEta(90061)).toBe('1d 1h')
    expect(formatDuration(0)).toBe('0s')
    expect(formatRatio(-1)).toBe('—')
    expect(formatRatio(10000)).toBe('∞')
    expect(formatRatio(1.234)).toBe('1.23')
    expect(formatPercent(0.9996)).toBe('99.9%')
    expect(formatPercent(1)).toBe('100%')
  })
  it('parses sizes', () => {
    expect(parseSize('1.5 GiB')).toBe(Math.round(1.5 * 1024 ** 3))
    expect(parseSize('512k')).toBe(512 * 1024)
    expect(parseSize('100')).toBe(100)
    expect(parseSize('abc')).toBeNull()
  })
})

describe('torrent states', () => {
  it('normalises legacy and unknown states', () => {
    expect(normalizeState('pausedUP')).toBe('stoppedUP')
    expect(normalizeState('weird')).toBe('unknown')
  })
  it('filters like qBittorrent', () => {
    const t = (state: Parameters<typeof normalizeState>[0], dl = 0, up = 0) => ({ state: normalizeState(state), dlspeed: dl, upspeed: up })
    expect(matchesStatus(t('stoppedDL'), 'downloading')).toBe(true)
    expect(matchesStatus(t('stoppedUP'), 'completed')).toBe(true)
    expect(matchesStatus(t('stoppedUP'), 'seeding')).toBe(false)
    expect(matchesStatus(t('stalledDL', 0, 10), 'active')).toBe(true)
    expect(matchesStatus(t('stalledDL'), 'inactive')).toBe(true)
    expect(matchesStatus(t('missingFiles'), 'errored')).toBe(true)
  })
  it('tracker hosts', () => {
    expect(trackerHost('udp://tracker.example.org:1337/announce')).toBe('tracker.example.org')
    expect(trackerHost('')).toBe('')
  })
})
