import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import {
  __resetDiagnosticsGate,
  clearBuffers,
  configureDiagnosticsGate,
  getDiagnosticsSnapshot,
} from '@/lib/diagnostics'
import { allowSubscriberFaults } from '@/lib/diagnostics/__tests__/subscriber-faults'
import { diagnosticsStore } from '@/lib/diagnostics/core/store'

import { createFetchWithCapture } from './fetch'

const URL = 'https://example.test/v1/chat'
const JSON_REPLY = '{"ok":true}'
const STREAM_REPLY = 'data: {"delta":"hi"}\n\ndata: [DONE]\n\n'

function jsonReply(): Response {
  return new Response(JSON_REPLY, { headers: { 'content-type': 'application/json' } })
}

function streamReply(status = 200): Response {
  return new Response(STREAM_REPLY, { status, headers: { 'content-type': 'text/event-stream' } })
}

// expo/fetch's FetchResponse.clone() throws, so the wrapper completes a stream at its headers.
function uncloneable(response: Response): Response {
  Object.defineProperty(response, 'clone', {
    value: () => {
      throw new Error('Not implemented')
    },
  })
  return response
}

// fetch.test.ts stubs the sink; this runs the real one, whose writes notify the subscriber.
describe('a diagnostics subscriber that throws', () => {
  let unsubscribe = () => {}

  function throwWhileTheCallIs(state: 'in_flight' | 'completed' | 'failed'): void {
    unsubscribe = diagnosticsStore.subscribe(({ httpCalls }) => {
      if (httpCalls.at(-1)?.state === state) throw new Error('render fault')
    })
  }

  beforeEach(() => {
    allowSubscriberFaults()
    clearBuffers()
    configureDiagnosticsGate({ isEnabled: () => true, isDebugEnabled: () => true })
    vi.spyOn(console, 'error').mockImplementation(() => {})
  })
  afterEach(() => {
    unsubscribe()
    clearBuffers()
    __resetDiagnosticsGate()
    vi.restoreAllMocks()
  })

  it.each<['in_flight' | 'completed', string, () => Response, string]>([
    ['in_flight', 'a JSON reply', jsonReply, JSON_REPLY],
    ['completed', 'a JSON reply', jsonReply, JSON_REPLY],
    ['completed', 'a reply rebuilt from its text', () => uncloneable(jsonReply()), JSON_REPLY],
    ['completed', 'a refusal sent as a stream', () => streamReply(429), STREAM_REPLY],
    ['completed', 'a stream on native', () => uncloneable(streamReply()), STREAM_REPLY],
  ])('while the call is %s leaves %s whole', async (state, _label, answer, body) => {
    throwWhileTheCallIs(state)
    const send = createFetchWithCapture({ source: 'unit-test', fetchImpl: async () => answer() })

    const reply = send(URL, { method: 'POST', body: '{}' }).then((response) => response.text())

    await expect(reply).resolves.toBe(body)
    expect(getDiagnosticsSnapshot().httpCalls).toMatchObject([{ state: 'completed' }])
  })

  it('leaves a stream recorded whole as completed', async () => {
    throwWhileTheCallIs('completed')
    const send = createFetchWithCapture({
      source: 'unit-test',
      fetchImpl: async () => streamReply(),
    })

    const response = await send(URL, { method: 'POST', body: '{}' })
    expect(await response.text()).toBe(STREAM_REPLY)

    await vi.waitFor(() =>
      expect(getDiagnosticsSnapshot().httpCalls[0]?.state).not.toBe('in_flight'),
    )
    expect(getDiagnosticsSnapshot().httpCalls).toMatchObject([
      { state: 'completed', responseBody: STREAM_REPLY },
    ])
  })

  it("leaves a failed call its own error, not the subscriber's", async () => {
    throwWhileTheCallIs('failed')
    const send = createFetchWithCapture({
      source: 'unit-test',
      fetchImpl: () => Promise.reject(new TypeError('fetch failed')),
    })

    await expect(send(URL)).rejects.toThrow('fetch failed')
    expect(getDiagnosticsSnapshot().httpCalls).toMatchObject([
      { state: 'failed', error: 'fetch failed' },
    ])
  })
})
