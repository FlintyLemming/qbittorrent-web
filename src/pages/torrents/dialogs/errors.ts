import { reportError } from '~/lib/errors'
import { syncNow } from '~/state/sync'

/**
 * Runs one change on the server, then brings the live state up to date. A failure becomes an error toast (none for a
 * 403: the sign-in page is taking over). Resolves to whether it worked.
 */
export async function act(run: () => Promise<unknown>): Promise<boolean> {
  try {
    await run()
  } catch (e) {
    reportError(e)
    return false
  }
  await syncNow()
  return true
}
