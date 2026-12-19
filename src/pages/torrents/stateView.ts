import type { TorrentState } from '~/api/types'
import type { IconName } from '~/ui/Icon'

/**
 * How a state looks in the list: the icon before the name and the colour of both (classes `tp-t-<tone>` in
 * torrents.css). Moving data is blue (down) or teal (up), finished is green, waiting and stopped are grey, checking is
 * amber and broken is red, as openlist-web's transfer list colours its tasks.
 */
export type Tone = 'dl' | 'up' | 'done' | 'wait' | 'off' | 'check' | 'err'

export interface StateView {
  icon: IconName
  tone: Tone
}

const VIEWS: Record<TorrentState, StateView> = {
  downloading: { icon: 'down', tone: 'dl' },
  forcedDL: { icon: 'force-start', tone: 'dl' },
  metaDL: { icon: 'magnet', tone: 'dl' },
  forcedMetaDL: { icon: 'magnet', tone: 'dl' },
  stalledDL: { icon: 'down', tone: 'wait' },
  queuedDL: { icon: 'clock', tone: 'wait' },
  stoppedDL: { icon: 'pause', tone: 'off' },
  checkingDL: { icon: 'refresh', tone: 'check' },
  checkingUP: { icon: 'refresh', tone: 'check' },
  checkingResumeData: { icon: 'refresh', tone: 'check' },
  allocating: { icon: 'hdd', tone: 'check' },
  uploading: { icon: 'up', tone: 'up' },
  forcedUP: { icon: 'force-start', tone: 'up' },
  stalledUP: { icon: 'up', tone: 'wait' },
  queuedUP: { icon: 'clock', tone: 'wait' },
  stoppedUP: { icon: 'check-circle', tone: 'done' },
  moving: { icon: 'move', tone: 'dl' },
  missingFiles: { icon: 'warning', tone: 'err' },
  error: { icon: 'warning', tone: 'err' },
  unknown: { icon: 'warning', tone: 'err' },
}

export const stateView = (s: TorrentState | undefined): StateView => (s && VIEWS[s]) || VIEWS.unknown

/** The progress bar's colour: green once complete, teal while checking, blue otherwise. */
export function barTone(s: TorrentState | undefined, progress: number): 'blue' | 'teal' | 'green' {
  if (progress >= 1) return 'green'
  const tone = stateView(s).tone
  return tone === 'check' ? 'teal' : 'blue'
}
