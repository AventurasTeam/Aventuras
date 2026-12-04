import { vi } from 'vitest'

import { runProviderCall } from '@/lib/ai/transport/provider-call'

// generate.ts sits past a suite's '@/lib/ai' mock, so this is the real call.
export { generateStructured as realGenerateStructured } from '@/lib/ai/generate'

/**
 * Stalls each provider attempt until its signal aborts, as a hung server does; returns each wait.
 * The suite mocks '@/lib/ai/transport/provider-call' itself: vi.mock hoists only in a test file.
 */
export function stallEachAttempt(): number[] {
  const waited: number[] = []
  vi.mocked(runProviderCall).mockImplementation(
    ({ abortSignal }) =>
      new Promise<never>((_resolve, reject) => {
        const startedAt = Date.now()
        abortSignal?.addEventListener(
          'abort',
          () => {
            waited.push(Date.now() - startedAt)
            reject(new DOMException('aborted', 'AbortError'))
          },
          { once: true },
        )
      }),
  )
  return waited
}

/** A provider attempt's reply, as runProviderCall returns it. */
export const providerReply = (value: unknown) =>
  ({ text: JSON.stringify(value), finishReason: 'stop', usage: undefined }) as never

/** The run's error for an attempt past its bound. */
export const timedOut = (detail: string) => ({ kind: 'provider', reason: 'timeout', detail })
