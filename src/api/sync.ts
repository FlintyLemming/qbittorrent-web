import type { MainData, PeersData } from './types'
import { getJSON } from './http'

export const mainData = (rid: number, signal?: AbortSignal): Promise<MainData> => getJSON<MainData>('sync/maindata', { rid }, signal)
export const torrentPeers = (hash: string, rid: number, signal?: AbortSignal): Promise<PeersData> =>
  getJSON<PeersData>('sync/torrentPeers', { hash, rid }, signal)
