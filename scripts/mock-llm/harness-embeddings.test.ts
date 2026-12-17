import { describe, expect, it } from 'vitest'

import { embedViaProvider, type ProviderInstanceWithStub } from '@/lib/ai'
import { EmbedderCallError } from '@/lib/embedder'

import { harnessPerTest, structuredCall } from './harness-calls'
import type { MockLlm } from '../../e2e/harness/mock-llm'

const started = harnessPerTest()

const MODEL = 'e2e/mock-embed:v1'

type EmbeddingsBody = {
  object: string
  model: string
  data: { object: string; index: number; embedding: number[] }[]
}

function postEmbeddings(llm: MockLlm, input: string[]): Promise<Response> {
  return fetch(`${llm.url}/embeddings`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ model: MODEL, input, encoding_format: 'float' }),
  })
}

function provider(llm: MockLlm): ProviderInstanceWithStub {
  return {
    id: 'prov_harness',
    type: 'openai-compatible',
    displayName: 'Harness',
    apiKey: '',
    favoriteModelIds: [],
    endpoint: llm.url,
  }
}

describe('startMockLlm — the opt-in embeddings route', () => {
  it('answers /embeddings 404 until the opt-in, recording nothing', async () => {
    const llm = await started()

    expect((await postEmbeddings(llm, ['a'])).status).toBe(404)
    expect(llm.embeddingRequests).toEqual([])
  })

  it('answers one vector per input, in input order, with the CORS headers', async () => {
    const llm = await started()
    llm.serveEmbeddings({ dim: 48 })

    const response = await postEmbeddings(llm, ['first', 'second', 'first'])
    expect(response.status).toBe(200)
    expect(response.headers.get('access-control-allow-origin')).toBe('*')
    const body = (await response.json()) as EmbeddingsBody
    expect(body.object).toBe('list')
    expect(body.model).toBe('e2e/mock-embed:v1')
    expect(body.data.map((row) => row.index)).toEqual([0, 1, 2])
    for (const row of body.data) {
      expect(row.embedding).toHaveLength(48)
      expect(row.embedding.every((value) => value !== 0 && value >= -1 && value < 1)).toBe(true)
    }
    expect(body.data[2].embedding).toEqual(body.data[0].embedding)
    expect(body.data[1].embedding).not.toEqual(body.data[0].embedding)
    expect(llm.embeddingRequests).toEqual([
      { model: 'e2e/mock-embed:v1', input: ['first', 'second', 'first'] },
    ])
    expect(llm.requests).toEqual([])
  })

  it('fails the next request once with the armed status, recording it', async () => {
    const llm = await started()
    llm.serveEmbeddings({ dim: 48 })

    llm.failNextEmbeddings()
    expect((await postEmbeddings(llm, ['a'])).status).toBe(500)
    expect((await postEmbeddings(llm, ['b'])).status).toBe(200)
    llm.failNextEmbeddings(400)
    expect((await postEmbeddings(llm, ['c'])).status).toBe(400)
    expect(llm.embeddingRequests.map((request) => request.input)).toEqual([['a'], ['b'], ['c']])
  })

  it('refuses a dimension the app could not store', async () => {
    const llm = await started()

    expect(() => llm.serveEmbeddings({ dim: 0 })).toThrow('bad embedding dim 0')
    expect(() => llm.serveEmbeddings({ dim: 1.5 })).toThrow('bad embedding dim 1.5')
  })

  it("parses through the app's provider embed call at the served dimension", async () => {
    const llm = await started()
    llm.serveEmbeddings({ dim: 48 })

    const { vectors, dim } = await embedViaProvider(provider(llm), MODEL, ['first', 'second'])
    expect(dim).toBe(48)
    expect(vectors).toHaveLength(2)
    expect(llm.embeddingRequests).toEqual([
      { model: 'e2e/mock-embed:v1', input: ['first', 'second'] },
    ])
  })

  it('reaches the app as a call failure on an armed 400, with no retry', async () => {
    const llm = await started()
    llm.serveEmbeddings({ dim: 48 })
    llm.failNextEmbeddings(400)

    await expect(embedViaProvider(provider(llm), MODEL, ['first'])).rejects.toBeInstanceOf(
      EmbedderCallError,
    )
    expect(llm.embeddingRequests).toHaveLength(1)
  })

  it('still answers and records a chat call after the opt-in', async () => {
    const llm = await started()
    llm.serveEmbeddings({ dim: 48 })

    expect((await structuredCall(llm, 'suggestion-refresh')).status).toBe(200)
    expect(llm.requests.map((request) => request.agent)).toEqual(['suggestion-refresh'])
    expect(llm.embeddingRequests).toEqual([])
  })
})
