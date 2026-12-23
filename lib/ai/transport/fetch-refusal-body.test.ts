import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import {
  __resetDiagnosticsGate,
  __resetHttpCallKnownSecrets,
  clearBuffers,
  configureDiagnosticsGate,
  getDiagnosticsSnapshot,
  registerProviderSecrets,
} from '@/lib/diagnostics'

import { createFetchWithCapture } from './fetch'

const KEY = 'sk-made-up-4f9a2c7e1b'
const REFUSAL = `{"error":{"message":"Clé refusée: ${KEY}."}}\r\n`

function refusal(contentType: string): Response {
  return new Response(REFUSAL, { status: 401, headers: { 'content-type': contentType } })
}

// expo/fetch's FetchResponse.clone() throws, so the wrapper rebuilds the response it hands on.
function uncloneable(response: Response): Response {
  Object.defineProperty(response, 'clone', {
    value: () => {
      throw new Error('Not implemented')
    },
  })
  return response
}

// fetch.test.ts stubs the sink; this runs the real one, which redacts what it stores.
describe('a refusal that quotes the key', () => {
  beforeEach(() => {
    clearBuffers()
    __resetHttpCallKnownSecrets()
    configureDiagnosticsGate({ isEnabled: () => true, isDebugEnabled: () => true })
    registerProviderSecrets({ apiKey: KEY })
  })
  afterEach(() => {
    clearBuffers()
    __resetHttpCallKnownSecrets()
    __resetDiagnosticsGate()
  })

  it.each<[string, () => Response]>([
    ['a JSON body', () => refusal('application/json')],
    ['an event-stream body', () => refusal('text/event-stream')],
    ['a body from a response that cannot be cloned', () => uncloneable(refusal('text/plain'))],
  ])('hands on %s byte for byte, and stores it with the key hidden', async (_label, answer) => {
    const send = createFetchWithCapture({ source: 'unit-test', fetchImpl: async () => answer() })

    const response = await send('https://example.test/v1/chat', { method: 'POST', body: '{}' })

    expect(response.status).toBe(401)
    expect(new Uint8Array(await response.arrayBuffer())).toEqual(new TextEncoder().encode(REFUSAL))
    expect(getDiagnosticsSnapshot().httpCalls).toMatchObject([
      { status: 401, responseBody: '{"error":{"message":"Clé refusée: ***."}}\r\n' },
    ])
  })
})
