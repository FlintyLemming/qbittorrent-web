import { t, type DictKey } from '~/i18n'
import type { FieldDef, FieldError, Section } from './model'

/**
 * A settings string by its key below "settings.". The field tables name their strings this way ('f.dl_limit',
 * 'o.encryption.0') to stay short; tests/settings/fields.test.ts checks that every one exists in both languages. A key
 * starting with "common." is one of the words every part shares ('common.none') and is used as it is.
 */
export const st = (key: string, params?: Record<string, string | number>): string =>
  t((key.startsWith('common.') ? key : `settings.${key}`) as DictKey, params)

export const labelKey = (def: FieldDef): string => def.label ?? `f.${def.id}`
export const helpKey = (def: FieldDef): string | null => (def.help === undefined ? null : def.help === true ? `h.${def.id}` : def.help)

export const fieldLabel = (def: FieldDef): string => st(labelKey(def))
export const fieldHelp = (def: FieldDef): string => {
  const k = helpKey(def)
  return k ? st(k) : ''
}
/** Why a field's value is refused ('请输入 0 到 65535 之间的数'). */
export const fieldErrorText = (e: FieldError): string => st(e.key, e.params)
export const sectionTitle = (s: Section): string => st(`s.${s.id}`)
export const sectionNote = (s: Section): string => (s.note ? st(`sh.${s.id}`) : '')

/** Every string key a section uses below "settings." (for the dictionary test); shared "common." ones are left out. */
export function sectionKeys(s: Section): string[] {
  const out = [`s.${s.id}`]
  if (s.note) out.push(`sh.${s.id}`)
  if (s.warn) out.push(s.warn)
  for (const f of s.fields) {
    out.push(labelKey(f))
    const h = helpKey(f)
    if (h) out.push(h)
    if (f.unit) out.push(`unit.${f.unit}`)
    if (f.placeholder) out.push(f.placeholder)
    // Options chosen at run time (proxy types) are covered by their own tests.
    if (f.options && typeof f.options !== 'function') for (const o of f.options) out.push(o.label)
  }
  return out.filter((k) => !k.startsWith('common.'))
}
