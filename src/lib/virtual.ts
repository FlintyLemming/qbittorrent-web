/** Rows to mount for a scroll position: `end` is exclusive, `overscan` rows are kept on each side. */
export function visibleRange(
  scrollTop: number,
  viewportH: number,
  rowH: number,
  count: number,
  overscan = 10,
): { start: number; end: number } {
  const top = Math.max(0, scrollTop)
  const start = Math.min(count, Math.max(0, Math.floor(top / rowH) - overscan))
  const end = Math.min(count, Math.ceil((top + viewportH) / rowH) + overscan)
  return { start: Math.min(start, end), end }
}
