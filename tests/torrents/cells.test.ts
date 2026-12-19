import { describe, expect, it } from 'vitest'
import { etaText, speedText } from '~/pages/torrents/cells'
import { torrent } from './fixtures'

describe('etaText', () => {
  it('counts down while downloading and reads ∞ when it cannot finish', () => {
    expect(etaText(torrent('a', { progress: 0.5, eta: 90 }))).toBe('1分 30秒')
    expect(etaText(torrent('a', { progress: 0.5, eta: 8640000 }))).toBe('∞')
  })

  it('shows a dash once finished, unless a share limit will stop the torrent', () => {
    expect(etaText(torrent('a', { progress: 1, eta: 8640000 }))).toBe('—')
    expect(etaText(torrent('a', { progress: 1, eta: -1 }))).toBe('—')
    expect(etaText(torrent('a', { progress: 1, eta: 7200 }))).toBe('2小时')
    expect(etaText(undefined)).toBe('—')
  })

  it('leaves idle speeds blank', () => {
    expect(speedText(0)).toBe('—')
    expect(speedText(undefined)).toBe('—')
    expect(speedText(2048)).toBe('2.0 KiB/s')
  })
})
