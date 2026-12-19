import { createEffect, onCleanup, onMount } from 'solid-js'
import type { PieceState } from '~/api/types'
import { availabilityRuns, pieceRuns, type PieceRun } from './pieces'

/**
 * The pieces of a torrent as one bar on a <canvas>: downloaded in the accent blue, downloading in amber (green would read
 * as done), missing as the track.
 */
export const PiecesBar = (props: { states: readonly PieceState[] | undefined; label: string }) => (
  <RunsBar runs={(cols) => pieceRuns(props.states ?? [], cols)} label={props.label} />
)

/** How many peers have each piece (Web API 2.15.1+): the accent blue, deeper where more peers have it. */
export const AvailabilityBar = (props: { values: readonly number[] | undefined; label: string }) => (
  <RunsBar runs={(cols) => availabilityRuns(props.values ?? [], cols)} label={props.label} />
)

/**
 * A bar of runs on a <canvas>, drawn in device pixels (sharp on high-DPI screens) with colours read from the CSS
 * tokens, so it follows the theme; redrawn when the data (what `runs` reads), its size, the theme or the screen's pixel
 * ratio change.
 */
function RunsBar(props: { runs: (cols: number) => PieceRun[]; label: string }) {
  let canvas!: HTMLCanvasElement
  let frame = 0

  const draw = () => {
    frame = 0
    const ctx = canvas.isConnected ? canvas.getContext?.('2d') : null
    if (!ctx) return
    const dpr = window.devicePixelRatio || 1
    const w = Math.max(1, Math.round(canvas.clientWidth * dpr))
    const h = Math.max(1, Math.round(canvas.clientHeight * dpr))
    if (canvas.width !== w) canvas.width = w
    if (canvas.height !== h) canvas.height = h
    const css = getComputedStyle(canvas)
    const color = (name: string) => css.getPropertyValue(name).trim() || 'transparent'
    ctx.clearRect(0, 0, w, h)
    ctx.fillStyle = color('--track')
    ctx.fillRect(0, 0, w, h)
    const have = color('--blue')
    const busy = color('--warn')
    for (const r of props.runs(w)) {
      ctx.globalAlpha = r.alpha
      ctx.fillStyle = r.state === 1 ? busy : have
      ctx.fillRect(r.start, 0, r.end - r.start, h)
    }
    ctx.globalAlpha = 1
  }
  // One draw per frame, after the theme attribute and layout have settled.
  const schedule = () => {
    if (!frame) frame = requestAnimationFrame(draw)
  }

  onMount(() => {
    // Tracks the data `runs` reads (the canvas width does not matter here).
    createEffect(() => {
      props.runs(1)
      schedule()
    })
    if (typeof ResizeObserver !== 'undefined') {
      const ro = new ResizeObserver(schedule)
      ro.observe(canvas)
      onCleanup(() => ro.disconnect())
    }
    // The theme lives on <html data-theme>; the tokens change with it.
    const mo = new MutationObserver(schedule)
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme', 'class', 'style'] })
    onCleanup(() => mo.disconnect())
    // Moving the window to a screen of another pixel ratio does not always resize the box.
    let mq: MediaQueryList | undefined
    const watchRatio = () => {
      mq?.removeEventListener('change', onRatio)
      mq = globalThis.matchMedia?.(`(resolution: ${window.devicePixelRatio || 1}dppx)`)
      mq?.addEventListener('change', onRatio)
    }
    const onRatio = () => {
      watchRatio()
      schedule()
    }
    watchRatio()
    onCleanup(() => {
      mq?.removeEventListener('change', onRatio)
      if (frame) cancelAnimationFrame(frame)
    })
  })

  return <canvas ref={canvas} class="td-pieces" role="img" aria-label={props.label} />
}
