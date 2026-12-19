import { describe, expect, it } from 'vitest'
import { bytesToKiB, commonValue, kibText, kibToBytes, parseKiBField, shareFormOf, shareLimitsOf } from '~/pages/torrents/dialogs/limits'

describe('speed limits', () => {
  it('converts between bytes/s and KiB/s, 0 or less meaning none', () => {
    expect(bytesToKiB(0)).toBe(0)
    expect(bytesToKiB(-1)).toBe(0)
    expect(bytesToKiB(100)).toBe(1) // under 1 KiB/s still reads as a limit
    expect(bytesToKiB(1024 * 300)).toBe(300)
    expect(kibToBytes(300)).toBe(307200)
    expect(kibToBytes(0)).toBe(0)
    expect(kibText(0)).toBe('')
    expect(kibText(undefined)).toBe('')
    expect(kibText(2048)).toBe('2')
  })

  it('parses a KiB/s field: empty and 0 are no limit, junk is null', () => {
    expect(parseKiBField('')).toBe(0)
    expect(parseKiBField(' 0 ')).toBe(0)
    expect(parseKiBField('1.5')).toBe(1536)
    expect(parseKiBField('-1')).toBeNull()
    expect(parseKiBField('1e3')).toBeNull()
    expect(parseKiBField('abc')).toBeNull()
  })

  it('finds the value a selection shares', () => {
    expect(commonValue([1, 1, 1])).toBe(1)
    expect(commonValue([1, 2])).toBeUndefined()
    expect(commonValue([])).toBeUndefined()
  })
})

describe('share limits', () => {
  it('reads -2 everywhere as global, -1 everywhere as none, anything else as custom', () => {
    expect(shareFormOf(-2, -2, -2).mode).toBe('global')
    expect(shareFormOf(-2, -2).mode).toBe('global') // servers without the inactive limit
    expect(shareFormOf(-1, -1, -1).mode).toBe('unlimited')
    expect(shareFormOf(1.5, -1, 30)).toMatchObject({ mode: 'custom', ratioOn: true, ratio: '1.5', seedOn: false, inactiveOn: true, inactive: '30' })
    expect(shareFormOf(-2, 60, -2)).toMatchObject({ mode: 'custom', ratioOn: false, seedOn: true, seed: '60' })
    expect(shareFormOf(0.3333333, -1, -1).ratio).toBe('0.33')
  })

  it('writes the API values; an unticked custom limit is "none"', () => {
    const base = shareFormOf(-2, -2, -2)
    expect(shareLimitsOf(base)).toEqual({ ratioLimit: -2, seedingTimeLimit: -2, inactiveSeedingTimeLimit: -2 })
    expect(shareLimitsOf({ ...base, mode: 'unlimited' })).toEqual({ ratioLimit: -1, seedingTimeLimit: -1, inactiveSeedingTimeLimit: -1 })
    expect(shareLimitsOf({ ...base, mode: 'custom', ratioOn: true, ratio: '2', seedOn: true, seed: '90' })).toEqual({
      ratioLimit: 2,
      seedingTimeLimit: 90,
      inactiveSeedingTimeLimit: -1,
    })
  })

  it('names the field that is out of range or not a number', () => {
    const custom = { ...shareFormOf(-2, -2, -2), mode: 'custom' as const }
    expect(shareLimitsOf({ ...custom, ratioOn: true, ratio: 'x' })).toEqual({ error: 'ratio' })
    expect(shareLimitsOf({ ...custom, ratioOn: true, ratio: '10000' })).toEqual({ error: 'ratio' })
    expect(shareLimitsOf({ ...custom, seedOn: true, seed: '1.5' })).toEqual({ error: 'seed' })
    expect(shareLimitsOf({ ...custom, inactiveOn: true, inactive: '600000' })).toEqual({ error: 'inactive' })
    // Unticked fields are not checked.
    expect(shareLimitsOf({ ...custom, ratio: 'x' })).not.toHaveProperty('error')
  })
})
