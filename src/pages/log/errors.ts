import { ApiError } from '~/api/http'

/**
 * Any failure of a log request as an ApiError (status 0: the server could not be reached), so a feed's error is always
 * one kind of value. Worded for people by the shared errorText (~/lib/errors).
 */
export function asApiError(e: unknown): ApiError {
  if (e instanceof ApiError) return e
  return new ApiError(0, e instanceof Error ? e.message : String(e))
}
