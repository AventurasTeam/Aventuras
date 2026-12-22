import { logger } from '@/lib/diagnostics'
import { messageOf } from '@/lib/thrown'

import { HfStatusError } from './failure'

export const HF_REQUEST_TIMEOUT_MS = 15_000

/**
 * One Hugging Face request; its timer runs through `read`, so a body that never ends times out
 * too. Logs `embedder.hf_request_failed` for a status outside `answers`, before `read` sees it,
 * and for anything thrown but an `HfStatusError`, whose status that already logged; then rethrows.
 */
export async function hfRequest<T>(
  fetchImpl: typeof fetch,
  url: string,
  read: (res: Response) => Promise<T>,
  answers: readonly number[] = [],
): Promise<T> {
  // AbortSignal.timeout is a static Hermes has historically lacked, so the timer is built by hand.
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), HF_REQUEST_TIMEOUT_MS)
  try {
    const res = await fetchImpl(url, { signal: controller.signal })
    if (!res.ok && !answers.includes(res.status)) {
      logger.warn('embedder.hf_request_failed', { url, status: res.status })
    }
    return await read(res)
  } catch (error) {
    if (!(error instanceof HfStatusError)) {
      logger.warn('embedder.hf_request_failed', { url, error: messageOf(error) })
    }
    throw error
  } finally {
    clearTimeout(timer)
  }
}
