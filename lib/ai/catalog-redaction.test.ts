import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import {
  __resetDiagnosticsGate,
  clearBuffers,
  configureDiagnosticsGate,
  getDiagnosticsSnapshot,
  setHttpCallKnownSecretValues,
  type HttpCall,
} from '@/lib/diagnostics'

import { fetchModelCatalog } from './catalog'
import type { ProviderType } from './provider-wire'
import type { ProviderInstanceWithStub } from './types'

const ANTHROPIC_KEY = 'sk-ant-redaction-probe-0001'
const OPENAI_KEY = 'sk-openai-redaction-probe-0002'
const GOOGLE_KEY = 'AIzaRedactionProbe0003'

const ANTHROPIC_PAGE = { data: [{ id: 'claude-haiku-4-5-20251001' }], has_more: false }
const OPENAI_PAGE = { object: 'list', data: [{ id: 'gpt-4o' }] }
const GOOGLE_PAGE = {
  models: [{ name: 'models/gemini-2.5-pro', supportedGenerationMethods: ['generateContent'] }],
}

// Never stored: the redaction set starts empty, so only the call's own registration hides the key.
function unsavedValue(type: ProviderType, apiKey: string): ProviderInstanceWithStub {
  return { id: `unsaved-${type}`, type, displayName: type, apiKey, favoriteModelIds: [] }
}

function answering(page: unknown): typeof fetch {
  return async () =>
    new Response(JSON.stringify(page), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    })
}

function capturedCalls(): readonly HttpCall[] {
  return getDiagnosticsSnapshot().httpCalls
}

beforeEach(() => {
  clearBuffers()
  setHttpCallKnownSecretValues([])
  configureDiagnosticsGate({ isEnabled: () => true, isDebugEnabled: () => false })
})

afterEach(() => {
  __resetDiagnosticsGate()
  setHttpCallKnownSecretValues([])
  clearBuffers()
})

describe('catalog fetch capture, for a key no stored provider holds', () => {
  it("hides Anthropic's x-api-key header", async () => {
    await fetchModelCatalog(unsavedValue('anthropic', ANTHROPIC_KEY), {
      fetchImpl: answering(ANTHROPIC_PAGE),
    })
    expect(capturedCalls()).toHaveLength(1)
    const [call] = capturedCalls()
    expect(call.source).toBe('provider:unsaved-anthropic')
    expect(call.requestHeaders['x-api-key']).toBe('***')
    expect(JSON.stringify(capturedCalls())).not.toContain(ANTHROPIC_KEY)
  })

  it("hides OpenAI's Bearer token", async () => {
    await fetchModelCatalog(unsavedValue('openai', OPENAI_KEY), {
      fetchImpl: answering(OPENAI_PAGE),
    })
    expect(capturedCalls()).toHaveLength(1)
    const [call] = capturedCalls()
    expect(call.requestHeaders.authorization).toBe('***')
    expect(JSON.stringify(capturedCalls())).not.toContain(OPENAI_KEY)
  })

  it("hides Google's key query parameter", async () => {
    await fetchModelCatalog(unsavedValue('google', GOOGLE_KEY), {
      fetchImpl: answering(GOOGLE_PAGE),
    })
    expect(capturedCalls()).toHaveLength(1)
    const [call] = capturedCalls()
    expect(new URL(call.url).searchParams.get('key')).toBe('***')
    expect(JSON.stringify(capturedCalls())).not.toContain(GOOGLE_KEY)
  })
})
