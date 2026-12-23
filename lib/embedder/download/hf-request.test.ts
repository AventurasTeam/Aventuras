import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest'

import { logger, type Logger } from '@/lib/diagnostics'

import { HfStatusError } from './failure'
import { hfRequest } from './hf-request'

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

const refusalMessage = ({ status, statusText }: Pick<Response, 'status' | 'statusText'>) =>
  `Listing refused: ${status} ${statusText}`

describe('hfRequest', () => {
  it("returns read's result and logs nothing for an OK response", async () => {
    const fetchImpl = fetchAnswering(() => new Response('hello'))

    await expect(
      hfRequest(fetchImpl, LISTING_URL, { read: (res) => res.text(), refusalMessage }),
    ).resolves.toBe('hello')

    expect(fetchImpl).toHaveBeenCalledWith(LISTING_URL, { signal: expect.any(AbortSignal) })
    expect(hfFailures()).toEqual([])
  })

  it.each([
    ['with no answers', undefined],
    ['outside the answers', { 401: 'no such model', 404: 'no such model' }],
  ])(
    "throws a status %s in the caller's words, unread, and logs it once",
    async (_what, answers) => {
      vi.useFakeTimers()
      const read = vi.fn(async () => 'never')

      const thrown = await hfRequest(
        fetchAnswering(() => new Response('oops', { status: 500, statusText: 'Server Error' })),
        LISTING_URL,
        { read, answers, refusalMessage },
      ).catch((e: unknown) => e)

      expect(thrown).toBeInstanceOf(HfStatusError)
      expect(thrown).toMatchObject({ status: 500, message: 'Listing refused: 500 Server Error' })
      expect(read).not.toHaveBeenCalled()
      expect(vi.getTimerCount()).toBe(0)
      expect(hfFailures()).toEqual([{ url: LISTING_URL, status: 500 }])
    },
  )

  it.each([
    [401, 'no such model'],
    [404, null],
    [410, ''],
  ])('returns the value a %i stands for, %j, unread and unlogged', async (status, value) => {
    vi.useFakeTimers()
    const read = vi.fn(async () => 'never')

    const result = await hfRequest<string | null>(
      fetchAnswering(() => new Response('no', { status })),
      LISTING_URL,
      { read, answers: { 401: 'no such model', 404: null, 410: '' }, refusalMessage },
    )

    expect(result).toBe(value)
    expect(read).not.toHaveBeenCalled()
    expect(vi.getTimerCount()).toBe(0)
    expect(hfFailures()).toEqual([])
  })

  it('logs a rejected fetch with its message and rethrows the same error', async () => {
    const error = new TypeError('Failed to fetch')
    const fetchImpl = vi.fn<typeof fetch>(async () => {
      throw error
    })

    const thrown = await hfRequest(fetchImpl, LISTING_URL, {
      read: async () => 'never',
      refusalMessage,
    }).catch((e: unknown) => e)

    expect(thrown).toBe(error)
    expect(hfFailures()).toEqual([{ url: LISTING_URL, error: 'Failed to fetch' }])
  })

  it('logs a body read cannot parse and rethrows it', async () => {
    const thrown = await hfRequest(
      fetchAnswering(() => new Response('not json')),
      LISTING_URL,
      { read: (res) => res.json(), refusalMessage },
    ).catch((e: unknown) => e)

    expect(thrown).toBeInstanceOf(SyntaxError)
    expect(hfFailures()).toEqual([{ url: LISTING_URL, error: (thrown as Error).message }])
  })

  it('clears its timer, logs once and rethrows when fetch throws synchronously', async () => {
    vi.useFakeTimers()
    const error = new TypeError('sync boom')
    const fetchImpl = vi.fn<typeof fetch>(() => {
      throw error
    })

    const thrown = await hfRequest(fetchImpl, LISTING_URL, {
      read: async () => 'never',
      refusalMessage,
    }).catch((e: unknown) => e)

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
      { read, refusalMessage },
    ).catch((e: unknown) => e)

    expect(thrown).toBe(error)
    expect(vi.getTimerCount()).toBe(0)
    expect(hfFailures()).toEqual([{ url: LISTING_URL, error: 'read boom' }])
  })

  it('clears its timer once read has returned', async () => {
    vi.useFakeTimers()

    await hfRequest(
      fetchAnswering(() => new Response('ok')),
      LISTING_URL,
      { read: (res) => res.text(), refusalMessage },
    )

    expect(vi.getTimerCount()).toBe(0)
  })

  it('aborts a body that never ends once the timer fires, and logs a timeout', async () => {
    vi.useFakeTimers()
    const fetchImpl = vi.fn<typeof fetch>(
      async (_url, init) => new Response(stalledBody(init?.signal)),
    )
    let outcome: unknown = 'pending'
    void hfRequest(fetchImpl, LISTING_URL, { read: (res) => res.text(), refusalMessage }).then(
      () => {
        outcome = 'resolved'
      },
      (error: unknown) => {
        outcome = error
      },
    )

    await vi.advanceTimersByTimeAsync(14_999)
    expect(outcome).toBe('pending')
    await vi.advanceTimersByTimeAsync(1)

    expect(outcome).toBeInstanceOf(Error)
    expect((outcome as Error).message).toBe('aborted')
    expect(hfFailures()).toEqual([{ url: LISTING_URL, error: 'timed out after 15000 ms' }])
  })

  it('logs a timeout when no headers come, and rethrows what fetch threw', async () => {
    vi.useFakeTimers()
    const abortError = new DOMException('This operation was aborted', 'AbortError')
    const fetchImpl = vi.fn<typeof fetch>(
      (_url, init) =>
        new Promise((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () => reject(abortError))
        }),
    )
    const thrown = hfRequest(fetchImpl, LISTING_URL, {
      read: async () => 'never',
      refusalMessage,
    }).catch((e: unknown) => e)

    await vi.advanceTimersByTimeAsync(15_000)

    expect(await thrown).toBe(abortError)
    expect(hfFailures()).toEqual([{ url: LISTING_URL, error: 'timed out after 15000 ms' }])
  })
})
