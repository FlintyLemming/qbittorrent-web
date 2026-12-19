import { afterEach, describe, expect, it, vi } from 'vitest'

const m = vi.hoisted(() => ({ syncNow: vi.fn(async () => {}), toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() } }))
vi.mock('~/state/sync', () => ({ syncNow: m.syncNow }))
vi.mock('~/ui/Toast', () => ({ toast: m.toast }))

import { ApiError } from '~/api/http'
import { errorText } from '~/lib/errors'
import { act } from '~/pages/torrents/dialogs/errors'

afterEach(() => vi.clearAllMocks())

describe('errorText (the wording the dialogs show)', () => {
  it("says the server cannot be reached, gives the server's own message, or the status", () => {
    expect(errorText(new ApiError(0, 'Failed to fetch'))).toBe('无法连接到 qBittorrent')
    expect(errorText(new ApiError(409, 'Cannot make save path'))).toBe('Cannot make save path')
    expect(errorText(new ApiError(500, 'HTTP 500'))).toBe('请求失败（HTTP 500）')
    expect(errorText(new ApiError(200, 'bad_json'))).toBe('qBittorrent 返回了无法识别的内容')
    expect(errorText(new Error('boom'))).toBe('boom')
    expect(errorText('odd')).toBe('odd')
  })
})

describe('act', () => {
  it('brings the live state up to date after a change', async () => {
    expect(await act(async () => 'Ok.')).toBe(true)
    expect(m.syncNow).toHaveBeenCalledTimes(1)
    expect(m.toast.error).not.toHaveBeenCalled()
  })

  it('reports a failure as a toast, but not a 403 (the sign-in page takes over)', async () => {
    expect(await act(() => Promise.reject(new ApiError(409, 'Cannot make save path')))).toBe(false)
    expect(m.toast.error).toHaveBeenCalledWith('操作失败：Cannot make save path')
    expect(await act(() => Promise.reject(new ApiError(403, 'Forbidden')))).toBe(false)
    expect(m.toast.error).toHaveBeenCalledTimes(1)
    expect(m.syncNow).not.toHaveBeenCalled()
  })
})
