import { createMemo, createSignal, For, onCleanup, onMount, type JSX } from 'solid-js'
import { visibleRange } from '~/lib/virtual'

export type VirtualListApi = { scrollToIndex(i: number): void; scrollTop(): number; /** The scroll container. */ el: HTMLDivElement }

/** Fixed-row-height list: only rows near the viewport are mounted. Scroll container holds `before`, the rows, then `after`. */
export function VirtualList(props: {
  count: number
  rowHeight: number
  overscan?: number
  class?: string
  renderRow: (i: number) => JSX.Element
  before?: JSX.Element
  after?: JSX.Element
  /** Height of sticky content pinned to the top of the viewport (a header in `before`); scrollToIndex keeps rows below it. */
  stickyTop?: number
  /**
   * Puts the rows in an element of the caller's (a role=grid with its own header row) between `before` and `after`,
   * which stay outside it. It must not be positioned: row offsets are measured from the scroll box.
   */
  wrap?: (rows: JSX.Element) => JSX.Element
  ref?: (api: VirtualListApi) => void
}) {
  let box!: HTMLDivElement
  let area!: HTMLDivElement
  const [top, setTop] = createSignal(0)
  const [height, setHeight] = createSignal(0)

  // Scroll offset relative to the row area, so a tall `before` block is accounted for.
  const sync = () => {
    setTop(box.scrollTop - area.offsetTop)
    setHeight(box.clientHeight)
  }

  onMount(() => {
    sync()
    if (typeof ResizeObserver !== 'undefined') {
      const ro = new ResizeObserver(sync)
      ro.observe(box)
      onCleanup(() => ro.disconnect())
    }
    props.ref?.({
      el: box,
      scrollTop: () => box.scrollTop,
      scrollToIndex(i) {
        const rowTop = area.offsetTop + i * props.rowHeight
        const rowBottom = rowTop + props.rowHeight
        const sticky = props.stickyTop ?? 0
        if (rowTop - sticky < box.scrollTop) box.scrollTop = rowTop - sticky
        else if (rowBottom > box.scrollTop + box.clientHeight) box.scrollTop = rowBottom - box.clientHeight
        sync()
      },
    })
  })

  const range = createMemo(() => visibleRange(top(), height(), props.rowHeight, props.count, props.overscan))
  const indices = createMemo(() => {
    const { start, end } = range()
    return Array.from({ length: end - start }, (_, k) => start + k)
  })

  const rows = (
    <div
      ref={area}
      class="vlist-area"
      style={{ height: `${props.count * props.rowHeight}px`, 'padding-top': `${range().start * props.rowHeight}px` }}
    >
      <For each={indices()}>{(i) => props.renderRow(i)}</For>
    </div>
  )
  const wrap = props.wrap
  return (
    <div ref={box} class={['vlist', props.class ?? ''].filter(Boolean).join(' ')} onScroll={sync}>
      {props.before}
      {wrap ? wrap(rows) : rows}
      {props.after}
    </div>
  )
}
