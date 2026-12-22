import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest'

import { logger, type Logger } from '@/lib/diagnostics'

import { HfStatusError } from './failure'
import { HF_REQUEST_TIMEOUT_MS, hfRequest } from './hf-request'

const LISTING_URL = 'https://huggingface.co/api/models/acme/x?blobs=true'

let warn: MockInstance<Logger['warn']>

beforeEach(() => {
  warn = vi.spyOn(logger, 'warn').mockImplementation(() => {})
})

afterEach(() => {
  warn.mockRestore()
  vi.useRealTimers()
})

function hfFailures(): unknown[] {
  return warn.mock.calls
    .filter(([kind]) => kind === 'embedder.hf_request_failed')
    .map(([, fields]) => fields)
}

function fetchAnswering(response: () => Response) {
  return vi.fn<typeof fetch>(async () => response())
}

// Like a real fetch, an abort on the request's signal errors its body stream.
function stalledBody(signal: AbortSignal | null | undefined): ReadableStream<Uint8Array> {
  return new ReadableStream<Uint8Array>({
    start(stream) {
      stream.enqueue(new TextEncoder().encode('{"id":'))
      signal?.addEventListener('abort', () => stream.error(new Error('aborted')))
    },
  })
}

describe('hfRequest', () => {
  it("returns read's result and logs nothing for an OK response", async () => {
    const fetchImpl = fetchAnswering(() => new Response('hello'))

    await expect(hfRequest(fetchImpl, LISTING_URL, (res) => res.text())).resolves.toBe('hello')

    expect(fetchImpl).toHaveBeenCalledWith(LISTING_URL, { signal: expect.any(AbortSignal) })
    expect(hfFailures()).toEqual([])
  })

  it('logs a status outside the answers, before handing the response to read', async () => {
    const order: string[] = []
    warn.mockImplementation(() => {
      order.push('logged')
    })

    const status = await hfRequest(
      fetchAnswering(() => new Response('oops', { status: 500 })),
      LISTING_URL,
      async (res) => {
        order.push('read')
        return res.status
      },
    )

    expect(status).toBe(500)
    expect(order).toEqual(['logged', 'read'])
    expect(hfFailures()).toEqual([{ url: LISTING_URL, status: 500 }])
  })

  it.each([401, 404])('logs nothing for a %i the caller takes as an answer', async (status) => {
    await hfRequest(
      fetchAnswering(() => new Response('no', { status })),
      LISTING_URL,
      async (res) => res.status,
      [401, 404],
    )

    expect(hfFailures()).toEqual([])
  })

  it('logs a rejected fetch with its message and rethrows the same error', async () => {
    const error = new TypeError('Failed to fetch')
    const fetchImpl = vi.fn<typeof fetch>(async () => {
      throw error
    })

    const thrown = await hfRequest(fetchImpl, LISTING_URL, async () => 'never').catch(
      (e: unknown) => e,
    )

    expect(thrown).toBe(error)
    expect(hfFailures()).toEqual([{ url: LISTING_URL, error: 'Failed to fetch' }])
  })

  it('logs a body read cannot parse and rethrows it', async () => {
    const thrown = await hfRequest(
      fetchAnswering(() => new Response('not json')),
      LISTING_URL,
      (res) => res.json(),
    ).catch((e: unknown) => e)

    expect(thrown).toBeInstanceOf(SyntaxError)
    expect(hfFailures()).toEqual([{ url: LISTING_URL, error: (thrown as Error).message }])
  })

  it('logs an HfStatusError read rejects with once, by its status', async () => {
    const refusal = new HfStatusError(500, 'fetch failed: 500')

    const thrown = await hfRequest(
      fetchAnswering(() => new Response('oops', { status: 500 })),
      LISTING_URL,
      async () => {
        throw refusal
      },
    ).catch((e: unknown) => e)

    expect(thrown).toBe(refusal)
    expect(hfFailures()).toEqual([{ url: LISTING_URL, status: 500 }])
  })

  it('clears its timer, logs once and rethrows when fetch throws synchronously', async () => {
    vi.useFakeTimers()
    const error = new TypeError('sync boom')
    const fetchImpl = vi.fn<typeof fetch>(() => {
      throw error
    })

    const thrown = await hfRequest(fetchImpl, LISTING_URL, async () => 'never').catch(
      (e: unknown) => e,
    )

    expect(thrown).toBe(error)
    expect(vi.getTimerCount()).toBe(0)
    expect(hfFailures()).toEqual([{ url: LISTING_URL, error: 'sync boom' }])
  })

  it('clears its timer, logs once and rethrows when read throws synchronously', async () => {
    vi.useFakeTimers()
    const error = new Error('read boom')
    const read = (): Promise<string> => {
      throw error
    }

    const thrown = await hfRequest(
      fetchAnswering(() => new Response('ok')),
      LISTING_URL,
      read,
    ).catch((e: unknown) => e)

    expect(thrown).toBe(error)
    expect(vi.getTimerCount()).toBe(0)
    expect(hfFailures()).toEqual([{ url: LISTING_URL, error: 'read boom' }])
  })

  it('logs an HfStatusError read throws synchronously by its status alone', async () => {
    vi.useFakeTimers()
    const refusal = new HfStatusError(500, 'fetch failed: 500')
    const read = (): Promise<string> => {
      throw refusal
    }

    const thrown = await hfRequest(
      fetchAnswering(() => new Response('oops', { status: 500 })),
      LISTING_URL,
      read,
    ).catch((e: unknown) => e)

    expect(thrown).toBe(refusal)
    expect(vi.getTimerCount()).toBe(0)
    expect(hfFailures()).toEqual([{ url: LISTING_URL, status: 500 }])
  })

  it('clears its timer once read has returned', async () => {
    vi.useFakeTimers()

    await hfRequest(
      fetchAnswering(() => new Response('ok')),
      LISTING_URL,
      (res) => res.text(),
    )

    expect(vi.getTimerCount()).toBe(0)
  })

  it('aborts a body that never ends once the timer fires, and logs it', async () => {
    vi.useFakeTimers()
    const fetchImpl = vi.fn<typeof fetch>(
      async (_url, init) => new Response(stalledBody(init?.signal)),
    )
    let outcome: unknown = 'pending'
    void hfRequest(fetchImpl, LISTING_URL, (res) => res.text()).then(
      () => {
        outcome = 'resolved'
      },
      (error: unknown) => {
        outcome = error
      },
    )

    await vi.advanceTimersByTimeAsync(HF_REQUEST_TIMEOUT_MS - 1)
    expect(outcome).toBe('pending')
    await vi.advanceTimersByTimeAsync(1)

    expect(outcome).toBeInstanceOf(Error)
    expect((outcome as Error).message).toBe('aborted')
    expect(hfFailures()).toEqual([{ url: LISTING_URL, error: 'aborted' }])
  })
})
