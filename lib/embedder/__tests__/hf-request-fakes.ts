import type { MockInstance } from 'vitest'

import type { Logger } from '@/lib/diagnostics'

/** The fields of each `embedder.hf_request_failed` a spied `logger.warn` was handed. */
export function hfFailures(warn: MockInstance<Logger['warn']>): unknown[] {
  return warn.mock.calls
    .filter(([kind]) => kind === 'embedder.hf_request_failed')
    .map(([, fields]) => fields)
}

/** Never ends. Like a real fetch's, the body errors once the request's signal aborts. */
export function stalledBody(
  firstChunk: string,
  signal: AbortSignal | null | undefined,
): ReadableStream<Uint8Array> {
  return new ReadableStream<Uint8Array>({
    start(stream) {
      stream.enqueue(new TextEncoder().encode(firstChunk))
      signal?.addEventListener('abort', () => stream.error(new Error('aborted')))
    },
  })
}
