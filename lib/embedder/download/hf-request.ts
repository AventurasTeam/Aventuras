import { logger } from '@/lib/diagnostics'
import { messageOf } from '@/lib/thrown'

import { HfStatusError } from './failure'

export const HF_REQUEST_TIMEOUT_MS = 15_000

export type HfRequest<T> = {
  /** Reads an OK response; it is handed no other. */
  read: (res: Response) => Promise<T>
  /** Each non-OK status that is an answer, with the value it stands for. */
  answers?: Readonly<Record<number, T>>
  /** The message of the `HfStatusError` any other non-OK status throws. */
  refusalMessage: (res: Pick<Response, 'status' | 'statusText'>) => string
}

function failureFields(error: unknown, timedOut: boolean): { status: number } | { error: string } {
  if (error instanceof HfStatusError) return { status: error.status }
  return { error: timedOut ? `timed out after ${HF_REQUEST_TIMEOUT_MS} ms` : messageOf(error) }
}

/**
 * One Hugging Face request; its timer runs through `read`, so a body that never ends times out
 * too. Logs `embedder.hf_request_failed` once for anything it throws: a refusal's status, the
 * timeout, or the error's message.
 */
export async function hfRequest<T>(
  fetchImpl: typeof fetch,
  url: string,
  { read, answers = {}, refusalMessage }: HfRequest<T>,
): Promise<T> {
  // A timer by hand: React Native's AbortSignal polyfill has no `timeout` (see lib/abort.ts).
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), HF_REQUEST_TIMEOUT_MS)
  try {
    const res = await fetchImpl(url, { signal: controller.signal })
    if (res.ok) return await read(res)
    if (res.status in answers) return answers[res.status]
    throw new HfStatusError(res.status, refusalMessage(res))
  } catch (error) {
    logger.warn('embedder.hf_request_failed', {
      url,
      ...failureFields(error, controller.signal.aborted),
    })
    throw error
  } finally {
    clearTimeout(timer)
  }
}
