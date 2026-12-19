import { describe, expect, it } from 'vitest'
import { ApiError } from '~/api/http'
import { errorText } from '~/lib/errors'
import { asApiError } from '~/pages/log/errors'

describe('log request errors', () => {
  it('keeps an ApiError as it is', () => {
    const e = new ApiError(409, 'Log is disabled')
    expect(asApiError(e)).toBe(e)
  })

  it('turns any other failure into an unreachable server (status 0)', () => {
    const e = asApiError(new TypeError('NetworkError'))
    expect(e).toBeInstanceOf(ApiError)
    expect(e.status).toBe(0)
    expect(e.message).toBe('NetworkError')
    expect(asApiError('boom').status).toBe(0)
  })

  it('is worded by the shared errorText', () => {
    expect(errorText(asApiError(new TypeError('NetworkError')))).toBe('无法连接到 qBittorrent')
    expect(errorText(new ApiError(200, 'bad_json'))).toBe('qBittorrent 返回了无法识别的内容')
    expect(errorText(new ApiError(409, 'Log is disabled'))).toBe('Log is disabled')
    expect(errorText(new ApiError(502, 'Bad Gateway'))).toBe('请求失败（HTTP 502）')
  })
})
