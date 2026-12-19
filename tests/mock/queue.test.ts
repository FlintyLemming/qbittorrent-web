// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { moveInQueue } from '../../mock/api-actions'
import { matchesFilter } from '../../mock/api-torrents'

describe('queue moves', () => {
  const q = ['a', 'b', 'c', 'd', 'e']
  it('moves the picked torrents one step, never past each other', () => {
    expect(moveInQueue(q, new Set(['c']), 'up')).toEqual(['a', 'c', 'b', 'd', 'e'])
    expect(moveInQueue(q, new Set(['a', 'b']), 'up')).toEqual(q)
    expect(moveInQueue(q, new Set(['b', 'd']), 'down')).toEqual(['a', 'c', 'b', 'e', 'd'])
    expect(moveInQueue(q, new Set(['e']), 'down')).toEqual(q)
  })

  it('moves them all to the top or bottom in their order', () => {
    expect(moveInQueue(q, new Set(['d', 'b']), 'top')).toEqual(['b', 'd', 'a', 'c', 'e'])
    expect(moveInQueue(q, new Set(['a', 'c']), 'bottom')).toEqual(['b', 'd', 'e', 'a', 'c'])
  })
})

describe('torrents/info filters', () => {
  it('follows qBittorrent, with the 4.x names too', () => {
    expect(matchesFilter('stoppedDL', 0, 'downloading')).toBe(true)
    expect(matchesFilter('pausedUP', 0, 'completed')).toBe(true)
    expect(matchesFilter('pausedUP', 0, 'stopped')).toBe(true)
    expect(matchesFilter('stoppedUP', 0, 'paused')).toBe(true)
    expect(matchesFilter('queuedUP', 0, 'resumed')).toBe(true)
    expect(matchesFilter('stalledDL', 10, 'active')).toBe(true)
    expect(matchesFilter('stalledDL', 0, 'inactive')).toBe(true)
    expect(matchesFilter('missingFiles', 0, 'errored')).toBe(true)
    expect(matchesFilter('checkingUP', 0, 'seeding')).toBe(true)
    expect(matchesFilter('moving', 0, 'active')).toBe(true)
  })
})
