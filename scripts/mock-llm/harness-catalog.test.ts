import { describe, expect, it } from 'vitest'

import { CatalogFetchError, fetchModelCatalog, testProvider } from '@/lib/ai'

import { harnessPerTest, structuredCall } from './harness-calls'
import type { MockCatalogModel, MockLlm } from '../../e2e/harness/mock-llm'

const started = harnessPerTest()

const MODELS: readonly MockCatalogModel[] = [
  {
    id: 'mock/narrator',
    context_length: 131_072,
    supported_parameters: ['tools', 'reasoning', 'structured_outputs', 'temperature'],
  },
  { id: 'mock/plain', context_length: 8_192 },
]

function openRouter(llm: MockLlm) {
  return {
    id: 'prov_openrouter',
    type: 'openrouter' as const,
    displayName: 'OpenRouter',
    apiKey: 'sk-mock',
    endpoint: llm.url,
    favoriteModelIds: [],
  }
}

describe('startMockLlm — the opt-in OpenRouter catalog', () => {
  it('answers /models and /key with 404 until the opt-in', async () => {
    const llm = await started()

    expect((await fetch(`${llm.url}/models`)).status).toBe(404)
    expect((await fetch(`${llm.url}/key`)).status).toBe(404)
    const error = await fetchModelCatalog(openRouter(llm)).catch((e: unknown) => e)
    expect(error).toBeInstanceOf(CatalogFetchError)
    expect(error).toMatchObject({ kind: 'http', status: 404 })
  })

  it('answers both routes 200 as JSON with the CORS headers after the opt-in', async () => {
    const llm = await started()
    llm.serveOpenRouterCatalog(MODELS)

    const models = await fetch(`${llm.url}/models`)
    expect(models.status).toBe(200)
    expect(models.headers.get('content-type')).toBe('application/json')
    expect(models.headers.get('access-control-allow-origin')).toBe('*')
    expect(await models.json()).toEqual({ data: MODELS })

    const key = await fetch(`${llm.url}/key`, { headers: { authorization: 'Bearer sk-mock' } })
    expect(key.status).toBe(200)
    expect(key.headers.get('access-control-allow-origin')).toBe('*')
    expect(await key.json()).toEqual({ data: { label: 'mock' } })
    expect(llm.requests).toEqual([])
  })

  it('serves /models to a GET with a query, and answers a POST to it 404', async () => {
    const llm = await started()
    llm.serveOpenRouterCatalog(MODELS)

    const queried = await fetch(`${llm.url}/models?x=1`)
    expect(queried.status).toBe(200)
    expect(await queried.json()).toEqual({ data: MODELS })

    expect((await fetch(`${llm.url}/models`, { method: 'POST' })).status).toBe(404)
    expect(llm.requests).toEqual([])
  })

  it('lists the served models with their windows and flags, recording nothing', async () => {
    const llm = await started()
    llm.serveOpenRouterCatalog(MODELS)

    expect(await fetchModelCatalog(openRouter(llm))).toEqual([
      {
        id: 'mock/narrator',
        contextWindow: 131_072,
        toolCalling: true,
        reasoning: true,
        structuredOutput: true,
      },
      { id: 'mock/plain', contextWindow: 8_192 },
    ])
    expect(llm.requests).toEqual([])
  })

  it('passes Test through the served catalog and /key, recording nothing', async () => {
    const llm = await started()
    llm.serveOpenRouterCatalog(MODELS)

    expect(await testProvider(openRouter(llm))).toEqual({ ok: true })
    expect(llm.requests).toEqual([])
  })

  it('still answers and records a chat call after the opt-in', async () => {
    const llm = await started()
    llm.serveOpenRouterCatalog(MODELS)

    expect((await structuredCall(llm, 'suggestion-refresh')).status).toBe(200)
    expect(llm.requests.map((request) => request.agent)).toEqual(['suggestion-refresh'])
  })
})
