/**
 * A drag handle between two panes (openlist-web's tree splitter): `dir` 'x' resizes a width (handle on a pane's right
 * edge), 'y' a height (handle on a bottom pane's top edge, dragging up grows it). Arrow keys nudge it by 16px.
 * `value` is the current size; `onChange` gets the new one, already clamped to [min, max].
 */
export function Splitter(props: {
  dir: 'x' | 'y'
  value: number
  min: number
  max: number
  onChange: (size: number) => void
  /** Dragging toward the start (left / up) grows the pane: a pane after the handle. */
  invert?: boolean
  label: string
}) {
  const clamp = (v: number) => Math.round(Math.min(props.max, Math.max(props.min, v)))
  const sign = () => (props.invert ? -1 : 1)
  const down = (e: PointerEvent) => {
    if (e.button !== 0) return
    e.preventDefault()
    const el = e.currentTarget as HTMLElement
    el.setPointerCapture(e.pointerId)
    const start = props.dir === 'x' ? e.clientX : e.clientY
    const from = props.value
    const move = (ev: PointerEvent) => props.onChange(clamp(from + sign() * ((props.dir === 'x' ? ev.clientX : ev.clientY) - start)))
    const up = () => {
      el.removeEventListener('pointermove', move)
      el.removeEventListener('pointerup', up)
      el.removeEventListener('pointercancel', up)
      document.body.classList.remove('resizing')
    }
    document.body.classList.add('resizing')
    el.addEventListener('pointermove', move)
    el.addEventListener('pointerup', up)
    el.addEventListener('pointercancel', up)
  }
  const key = (e: KeyboardEvent) => {
    const grow = props.dir === 'x' ? ['ArrowRight', 'ArrowLeft'] : ['ArrowDown', 'ArrowUp']
    const i = grow.indexOf(e.key)
    if (i < 0) return
    e.preventDefault()
    props.onChange(clamp(props.value + sign() * (i === 0 ? 16 : -16)))
  }
  return (
    <div
      class="splitter"
      classList={{ 'splitter-x': props.dir === 'x', 'splitter-y': props.dir === 'y' }}
      role="separator"
      aria-orientation={props.dir === 'x' ? 'vertical' : 'horizontal'}
      aria-label={props.label}
      aria-valuenow={props.value}
      aria-valuemin={props.min}
      aria-valuemax={props.max}
      tabindex="0"
      onPointerDown={down}
      onKeyDown={key}
    />
  )
}
