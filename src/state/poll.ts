export interface Visibility {
  readonly visibilityState: DocumentVisibilityState
  addEventListener(t: 'visibilitychange', f: () => void): void
  removeEventListener(t: 'visibilitychange', f: () => void): void
}

/**
 * Polls `run` with a non-overlapping setTimeout chain (`every` ms after the previous run settles).
 * Pauses with no pending timer while the tab is hidden, polls immediately when visible again,
 * and keeps checking `allowed()` on schedule without stopping the chain.
 */
export function startPolling(
  run: () => Promise<unknown>,
  every: number,
  o?: { allowed?: () => boolean; doc?: Visibility },
): () => void {
  const doc: Visibility = o?.doc ?? document
  const allowed = o?.allowed
  const hidden = () => doc.visibilityState === 'hidden'
  let stopped = false
  let inFlight = false
  let timer: ReturnType<typeof setTimeout> | undefined

  const clearTimer = () => {
    if (timer !== undefined) {
      clearTimeout(timer)
      timer = undefined
    }
  }

  const schedule = () => {
    if (stopped || hidden()) return
    clearTimer()
    timer = setTimeout(() => {
      timer = undefined
      void tick()
    }, every)
  }

  async function tick(): Promise<void> {
    if (stopped || inFlight || hidden()) return
    if (allowed && !allowed()) {
      schedule()
      return
    }
    inFlight = true
    try {
      await run()
    } catch {
      // Keep polling after an unexpected error.
    } finally {
      inFlight = false
      if (!stopped && !hidden()) schedule()
    }
  }

  const onVis = () => {
    if (stopped) return
    clearTimer()
    if (!hidden()) void tick()
  }

  doc.addEventListener('visibilitychange', onVis)
  void tick()

  return () => {
    if (stopped) return
    stopped = true
    clearTimer()
    doc.removeEventListener('visibilitychange', onVis)
  }
}
