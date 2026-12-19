export type LogViewName = 'main' | 'peers' | 'stats'

const VIEWS: readonly LogViewName[] = ['main', 'peers', 'stats']

/** The view of a "#/log/<view>" route; an empty or unknown one is the general log. */
export function viewOf(sub: string): LogViewName {
  const head = sub.split('/')[0] ?? ''
  return (VIEWS as readonly string[]).includes(head) ? (head as LogViewName) : 'main'
}
