import { createMemo, createRenderEffect, type JSX } from 'solid-js'
import type { FilePriority } from '~/api/types'
import { t, type DictKey } from '~/i18n'
import { Select } from '~/ui/Field'
import { SvgIcon } from '~/ui/Icon'
import type { Prio } from './filetree'

/** Glyphs the shared icon set lacks (16-unit viewBox, stroked in currentColor). */
export const GLYPHS = {
  expandAll: '<path d="M4 3.5l4 4 4-4M4 8.5l4 4 4-4"/>',
  collapseAll: '<path d="M4 7.5l4-4 4 4M4 12.5l4-4 4 4"/>',
  ban: '<circle cx="8" cy="8" r="5.75"/><path d="M3.9 12.1l8.2-8.2"/>',
  announce: '<path d="M2.5 6.5v3h2l4 3v-9l-4 3z"/><path d="M11 5.5a3.5 3.5 0 0 1 0 5M12.8 3.8a6 6 0 0 1 0 8.4"/>',
} as const

export const Glyph = (props: { name: keyof typeof GLYPHS; size?: number }) => <SvgIcon svg={GLYPHS[props.name]} size={props.size ?? 14} />

/** A square icon-only button with a drawn glyph (IconButton's look). */
export function GlyphButton(props: { glyph: keyof typeof GLYPHS; label: string; disabled?: boolean; onClick: (e: MouseEvent) => void }) {
  return (
    <button type="button" class="btn icon-btn" title={props.label} aria-label={props.label} disabled={props.disabled} onClick={(e) => props.onClick(e)}>
      <Glyph name={props.glyph} />
    </button>
  )
}

/**
 * A bare check box out of the Tab order, named by `label`: the grid is one Tab stop, and the shared Checkbox (named by
 * aria-label now) still takes no tabindex. Controlled.
 */
export function CheckBox(props: { checked: boolean; indeterminate?: boolean; label: string; disabled?: boolean; onChange: () => void }) {
  const el = (
    <input
      type="checkbox"
      class="ck"
      aria-label={props.label}
      disabled={props.disabled}
      tabindex="-1"
      onChange={() => {
        props.onChange()
        // Stays as the data says until the server's answer changes it.
        el.checked = props.checked
        el.indeterminate = !!props.indeterminate
      }}
    />
  ) as HTMLInputElement
  createRenderEffect(() => {
    el.indeterminate = !!props.indeterminate
    el.checked = props.checked
  })
  return el
}

export const PRIORITIES: readonly FilePriority[] = [0, 1, 6, 7]

const PRIO_KEY: Record<FilePriority, DictKey> = {
  0: 'details.prio.skip',
  1: 'details.prio.normal',
  6: 'details.prio.high',
  7: 'details.prio.max',
}

export const prioLabel = (p: Prio): string => (p === 'mixed' ? t('details.prio.mixed') : t(PRIO_KEY[p] ?? 'details.prio.normal'))

/** A compact priority select for a content row; a folder whose files differ shows 混合 (not choosable). */
export function PrioritySelect(props: { value: Prio; label: string; disabled?: boolean; onChange: (p: FilePriority) => void }) {
  const mixed = createMemo(() => props.value === 'mixed')
  // The same option objects while the value moves between priorities, so the select's options stay put.
  const options = createMemo(() => [
    ...(mixed() ? [{ value: 'mixed', label: prioLabel('mixed'), disabled: true }] : []),
    ...PRIORITIES.map((p) => ({ value: String(p), label: prioLabel(p) })),
  ])
  return (
    <span class="td-prio">
      <Select
        value={String(props.value)}
        options={options()}
        aria-label={props.label}
        disabled={props.disabled}
        // The grid is one Tab stop; from the keyboard, priorities are set through the selection's menu.
        tabindex={-1}
        // Controlled: after a pick it shows the data's value until the refresh brings the new one.
        onChange={(v) => {
          if (v !== 'mixed') props.onChange(Number(v) as FilePriority)
        }}
      />
    </span>
  )
}

/** Stops a press inside a row's control from reaching the row (selection, double click). */
export function Ctl(props: { children: JSX.Element; class?: string }) {
  const stop = (e: Event) => e.stopPropagation()
  return (
    <span class={['td-ctl', props.class ?? ''].filter(Boolean).join(' ')} onMouseDown={stop} onClick={stop} onDblClick={stop}>
      {props.children}
    </span>
  )
}
