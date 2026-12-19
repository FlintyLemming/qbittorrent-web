// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { enActions } from '~/i18n/en.actions'
import { zhActions } from '~/i18n/zh-CN.actions'

/** The {name} placeholders of a string, with English plural groups ({n|one|other}) read as their key. */
const params = (s: string): string[] => {
  const out = new Set<string>()
  for (const m of s.matchAll(/\{(\w+)(?:\|[^{}]*(?:\{\w+\}[^{}]*)*)*\}/g)) out.add(m[1]!)
  return [...out].sort()
}

describe('actions strings', () => {
  it('have the same keys in both languages, all prefixed "actions."', () => {
    expect(Object.keys(enActions).sort()).toEqual(Object.keys(zhActions).sort())
    for (const k of Object.keys(zhActions)) expect(k.startsWith('actions.'), k).toBe(true)
  })

  it('use the same placeholders in both languages', () => {
    for (const [k, zh] of Object.entries(zhActions)) {
      expect(params(enActions[k as keyof typeof zhActions]), k).toEqual(params(zh))
    }
  })
})
