import type { TransferInfo } from './types'
import { getJSON, getText, post } from './http'

export const transferInfo = (): Promise<TransferInfo> => getJSON<TransferInfo>('transfer/info')
/** true while the alternative ("turtle") speed limits are on. */
export const speedLimitsMode = async (): Promise<boolean> => (await getText('transfer/speedLimitsMode')).trim() === '1'
export const toggleSpeedLimitsMode = (): Promise<string> => post('transfer/toggleSpeedLimitsMode')
/** Bytes/s; 0 = unlimited. These are the limits of the mode now in force (normal or alternative). */
export const downloadLimit = async (): Promise<number> => Number(await getText('transfer/downloadLimit')) || 0
export const uploadLimit = async (): Promise<number> => Number(await getText('transfer/uploadLimit')) || 0
export const setDownloadLimit = (limit: number): Promise<string> => post('transfer/setDownloadLimit', { limit: Math.max(0, Math.round(limit)) })
export const setUploadLimit = (limit: number): Promise<string> => post('transfer/setUploadLimit', { limit: Math.max(0, Math.round(limit)) })
/** Web API 2.16.2+ (qBittorrent 5.3): stops / resumes all transfers at once (`server_state.session_state`). */
export const pauseSession = (): Promise<string> => post('transfer/pauseSession')
export const resumeSession = (): Promise<string> => post('transfer/resumeSession')
/** "ip:port" each */
export const banPeers = (peers: string[]): Promise<string> => post('transfer/banPeers', { peers: peers.join('|') })
