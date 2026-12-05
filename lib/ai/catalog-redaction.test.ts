import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import {
  __resetDiagnosticsGate,
  clearBuffers,
  configureDiagnosticsGate,
  getDiagnosticsSnapshot,
  __resetHttpCallKnownSecrets,
  type HttpCall,
} from '@/lib/diagnostics'

import { fetchModelCatalog } from './catalog'
import type { ProviderType } from './provider-wire'
import { testProvider } from './test-provider'
import type { ProviderInstanceWithStub } from './types'

const ANTHROPIC_KEY = 'sk-ant-redaction-probe-0001'
const OPENAI_KEY = 'sk-openai-redaction-probe-0002'
const GOOGLE_KEY = 'AIzaRedactionProbe0003'
const OPENROUTER_KEY = 'sk-or-redaction-probe-0004'
const NIM_KEY = 'nvapi-redaction-probe-0005'
const NANOGPT_KEY = 'nano-redaction-probe-0006'

const OPENROUTER_PAGE = { data: [{ id: 'qwen/qwen3-32b' }] }
const NIM_PAGE = { object: 'list', data: [{ id: 'meta/llama-3.3-70b-instruct' }] }
const NANOGPT_PAGE = { object: 'list', data: [{ id: 'prism-ml/ternary-bonsai-2-27b' }] }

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
  __resetHttpCallKnownSecrets()
  configureDiagnosticsGate({ isEnabled: () => true, isDebugEnabled: () => false })
})

afterEach(() => {
  __resetDiagnosticsGate()
  __resetHttpCallKnownSecrets()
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

  it("hides NanoGPT's Bearer token", async () => {
    await fetchModelCatalog(unsavedValue('nanogpt', NANOGPT_KEY), {
      fetchImpl: answering(NANOGPT_PAGE),
    })
    expect(capturedCalls()).toHaveLength(1)
    const [call] = capturedCalls()
    expect(call.source).toBe('provider:unsaved-nanogpt')
    expect(call.requestHeaders.authorization).toBe('***')
    expect(JSON.stringify(capturedCalls())).not.toContain(NANOGPT_KEY)
  })
})

describe('testProvider capture, for a key no stored provider holds', () => {
  it("hides Anthropic's x-api-key header", async () => {
    expect(
      await testProvider(unsavedValue('anthropic', ANTHROPIC_KEY), {
        fetchImpl: answering(ANTHROPIC_PAGE),
      }),
    ).toStrictEqual({ ok: true })
    const [call] = capturedCalls()
    expect(call.requestHeaders['x-api-key']).toBe('***')
    expect(JSON.stringify(capturedCalls())).not.toContain(ANTHROPIC_KEY)
  })

  it("hides OpenAI's Bearer token", async () => {
    expect(
      await testProvider(unsavedValue('openai', OPENAI_KEY), { fetchImpl: answering(OPENAI_PAGE) }),
    ).toStrictEqual({ ok: true })
    const [call] = capturedCalls()
    expect(call.requestHeaders.authorization).toBe('***')
    expect(JSON.stringify(capturedCalls())).not.toContain(OPENAI_KEY)
  })

  it("hides Google's key query parameter", async () => {
    expect(
      await testProvider(unsavedValue('google', GOOGLE_KEY), { fetchImpl: answering(GOOGLE_PAGE) }),
    ).toStrictEqual({ ok: true })
    const [call] = capturedCalls()
    expect(new URL(call.url).searchParams.get('key')).toBe('***')
    expect(JSON.stringify(capturedCalls())).not.toContain(GOOGLE_KEY)
  })

  it("hides the Bearer token on OpenRouter's /key", async () => {
    expect(
      await testProvider(unsavedValue('openrouter', OPENROUTER_KEY), {
        fetchImpl: answering(OPENROUTER_PAGE),
      }),
    ).toStrictEqual({ ok: true })
    const keyCall = capturedCalls().find((call) => call.url.endsWith('/key'))
    expect(keyCall?.source).toBe('provider:unsaved-openrouter')
    expect(keyCall?.requestHeaders.authorization).toBe('***')
    expect(JSON.stringify(capturedCalls())).not.toContain(OPENROUTER_KEY)
  })

  it("hides the Bearer token on NanoGPT's personalized route", async () => {
    expect(
      await testProvider(unsavedValue('nanogpt', NANOGPT_KEY), {
        fetchImpl: answering(NANOGPT_PAGE),
      }),
    ).toStrictEqual({ ok: true })
    const keyCall = capturedCalls().find((call) => call.url.endsWith('/personalized/v1/models'))
    expect(keyCall?.source).toBe('provider:unsaved-nanogpt')
    expect(keyCall?.requestHeaders.authorization).toBe('***')
    expect(JSON.stringify(capturedCalls())).not.toContain(NANOGPT_KEY)
  })

  it("hides the Bearer token on NIM's key-check POST", async () => {
    expect(
      await testProvider(unsavedValue('nvidia-nim', NIM_KEY), { fetchImpl: answering(NIM_PAGE) }),
    ).toStrictEqual({ ok: true })
    const postCall = capturedCalls().find((call) => call.method === 'POST')
    expect(postCall?.source).toBe('provider:unsaved-nvidia-nim')
    expect(postCall?.requestHeaders.authorization).toBe('***')
    expect(JSON.stringify(capturedCalls())).not.toContain(NIM_KEY)
  })
})

describe('custom header capture, for a value no stored provider holds', () => {
  // Under the 20-character floor: hidden by the header's name alone.
  const PROXY_VALUE = 'tok-77'

  it('hides a short custom header value in the catalog fetch', async () => {
    await fetchModelCatalog(
      { ...unsavedValue('openai', OPENAI_KEY), customHeaders: { 'X-Proxy-Auth': PROXY_VALUE } },
      { fetchImpl: answering(OPENAI_PAGE) },
    )

    const [call] = capturedCalls()
    expect(call.requestHeaders['x-proxy-auth']).toBe('***')
    expect(JSON.stringify(capturedCalls())).not.toContain(PROXY_VALUE)
  })

  it("hides it on every request of Test, OpenRouter's /key included", async () => {
    expect(
      await testProvider(
        {
          ...unsavedValue('openrouter', OPENROUTER_KEY),
          customHeaders: { 'X-Proxy-Auth': PROXY_VALUE },
        },
        { fetchImpl: answering(OPENROUTER_PAGE) },
      ),
    ).toStrictEqual({ ok: true })

    expect(capturedCalls()).toHaveLength(2)
    expect(capturedCalls().map((call) => call.requestHeaders['x-proxy-auth'])).toStrictEqual([
      '***',
      '***',
    ])
    expect(JSON.stringify(capturedCalls())).not.toContain(PROXY_VALUE)
  })
})
