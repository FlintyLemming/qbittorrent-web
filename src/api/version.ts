/**
 * The server's Web API version ("2.11.4"), set once at sign-in (src/state/session.ts). Endpoints and fields that changed
 * between versions branch on it: 5.0 (API 2.11) renamed pause/resume to stop/start, `paused` to `stopped`.
 */
let current = '2.11.0'

export function setApiVersion(v: string): void {
  if (/^\d+(\.\d+)*$/.test(v.trim())) current = v.trim()
}

export const apiVersion = (): string => current

/** Compares dotted versions numerically: compareVersions('2.10.1', '2.9') > 0. */
export function compareVersions(a: string, b: string): number {
  const pa = a.split('.').map(Number)
  const pb = b.split('.').map(Number)
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const d = (pa[i] ?? 0) - (pb[i] ?? 0)
    if (d !== 0) return d < 0 ? -1 : 1
  }
  return 0
}

export const apiAtLeast = (v: string): boolean => compareVersions(current, v) >= 0

/** qBittorrent 5.0 and later: stop/start, `stopped`, stoppedDL / stoppedUP. */
export const usesStop = (): boolean => apiAtLeast('2.11.0')
