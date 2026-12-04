import { describe, expect, it } from 'vitest'

import { providerInstanceSchema } from '@/lib/db'

import {
  fetchModelCatalog,
  normalizeModelCatalog,
  readContextWindow,
  readToolCalling,
} from './catalog'
import {
  dedupeCatalogEntries,
  isEmbeddingId,
  NIM_EXCLUDED_PARTS,
  nimKeepsModel,
} from './catalog-rows'
import type { ProviderInstanceWithStub } from './types'

const provider: ProviderInstanceWithStub = {
  id: 'prov-1',
  type: 'openai-compatible',
  displayName: 'Local',
  apiKey: 'sk-local',
  endpoint: 'http://localhost:1234/v1',
  favoriteModelIds: [],
}

function jsonResponse(body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status: 200,
    headers: { 'content-type': 'application/json' },
  })
}

// A llama.cpp router's /models, trimmed: only a loaded model has `meta`, and `context_length` is
// the trained maximum, not the window the server runs the model at.
const ROUTER_CATALOG = {
  data: [
    {
      id: 'Gemma4-26B-A4B-QAT-MTP',
      object: 'model',
      owned_by: 'llamacpp',
      context_length: 262144,
      meta: { n_vocab: 262144, n_ctx: 65536, n_ctx_train: 262144 },
    },
    { id: 'Gemma4-26B', object: 'model', owned_by: 'llamacpp', context_length: 262144 },
  ],
}

// OpenRouter's /api/v1/models, trimmed: every row lists the request parameters the model accepts,
// and `context_length` is the served limit, which readContextWindow never reads.
const OPENROUTER_CATALOG = {
  data: [
    {
      id: 'qwen/qwen3-32b',
      context_length: 40960,
      supported_parameters: ['max_tokens', 'temperature', 'tool_choice', 'tools'],
    },
    {
      id: 'sao10k/l3-euryale-70b',
      context_length: 8192,
      supported_parameters: ['max_tokens', 'temperature', 'top_p'],
    },
  ],
}

// Mistral's /v1/models row, trimmed: a capabilities object of booleans.
const MISTRAL_ROW = {
  id: 'mistral-small-latest',
  object: 'model',
  capabilities: { completion_chat: true, function_calling: true, vision: false },
  max_context_length: 32768,
}

// NIM's GET /v1/models on 2026-12-04, keyed and keyless alike, in the order it lists them.
const NIM_LISTED_IDS = [
  'bigcode/starcoder2-15b',
  'fastino/gliner2-pii',
  'google/gemma-3-12b-it',
  'google/gemma-3-4b-it',
  'minimaxai/minimax-m3.1-flash',
  'mistralai/mistral-large-4-1t-a52b',
  'moonshotai/kimi-k3.1-pro',
  'nvidia/ai-synthetic-video-detector',
  'nvidia/cosmos-reason2-8b',
  'nvidia/embed-qa-4',
  'nvidia/ising-calibration-1.5-31b',
  'nvidia/llama-3.1-nemoguard-8b-topic-control',
  'nvidia/llama-3.1-nemotron-safety-guard-8b-v3',
  'nvidia/llama-3.2-nemoretriever-1b-vlm-embed-v1',
  'nvidia/llama-3.2-nv-embedqa-1b-v1',
  'nvidia/nemotron-3-nano-omni-30b-a3b-reasoning',
  'nvidia/nemotron-3-ultra-550b-a55b',
  'nvidia/nemotron-3.5-bolt-e4b',
  'nvidia/nemotron-3.5-content-safety',
  'nvidia/nemotron-3.5-embed-1b',
  'nvidia/nemotron-3.5-embed-8b',
  'nvidia/nemotron-3.5-lightning-30b-a3b',
  'nvidia/nemotron-3.5-super-vl-120b-a12b',
  'nvidia/nv-embedqa-mistral-7b-v2',
  'nvidia/nvclip',
  'nvidia/riva-translate-4b-instruct-v2',
  'poolside/laguna-xs-2.1',
  'snowflake/arctic-embed-l',
  'stepfun-ai/step-5-preview',
  'thinkingmachines/inkling-2-small',
  'z-ai/glm-5.3-flash',
]

// The 15 of them that generate text.
const NIM_KEPT_IDS = [
  'google/gemma-3-12b-it',
  'google/gemma-3-4b-it',
  'minimaxai/minimax-m3.1-flash',
  'mistralai/mistral-large-4-1t-a52b',
  'moonshotai/kimi-k3.1-pro',
  'nvidia/cosmos-reason2-8b',
  'nvidia/nemotron-3-nano-omni-30b-a3b-reasoning',
  'nvidia/nemotron-3-ultra-550b-a55b',
  'nvidia/nemotron-3.5-bolt-e4b',
  'nvidia/nemotron-3.5-lightning-30b-a3b',
  'nvidia/riva-translate-4b-instruct-v2',
  'poolside/laguna-xs-2.1',
  'stepfun-ai/step-5-preview',
  'thinkingmachines/inkling-2-small',
  'z-ai/glm-5.3-flash',
]

// One id per excluded part, each holding that part and no other.
const NIM_DROPPED_BY_PART: [string, string][] = [
  ['nvidia/embed-qa-4', 'embed'],
  ['nvidia/nv-retriever-qa-v1', 'retriever'],
  ['baai/bge-m3', 'bge'],
  ['meta/llama-guard-4-12b', 'guard'],
  ['nvidia/shield-8b', 'shield'],
  ['nvidia/nemotron-3.5-content-safety', 'safety'],
  ['fastino/gliner2-pii', 'gliner'],
  ['nvidia/llama-3.1-nemotron-70b-reward', 'reward'],
  ['microsoft/phi-3-vision-128k-instruct', 'vision'],
  ['microsoft/phi-4-multimodal-instruct', 'multimodal'],
  ['nvidia/nemotron-3.5-super-vl-120b-a12b', 'vl'],
  ['nvidia/cosmos-vlm-8b', 'vlm'],
  ['nvidia/nvclip', 'nvclip'],
  ['google/paligemma', 'paligemma'],
  ['microsoft/kosmos-2', 'kosmos'],
  ['google/deplot', 'deplot'],
  ['adept/fuyu-8b', 'fuyu'],
  ['nvidia/neva-22b', 'neva'],
  ['nvidia/vila', 'vila'],
  ['nvidia/nemotron-parse', 'parse'],
  ['nvidia/ai-synthetic-video-detector', 'video'],
  ['nvidia/ising-calibration-1.5-31b', 'calibration'],
  ['ibm/granite-34b-code-instruct', 'code'],
  ['writer/palmyra-med-70b', 'med'],
  ['writer/palmyra-fin-70b-32k', 'fin'],
  ['nvidia/llama3-chatqa-1.5-8b', 'chatqa'],
  ['bigcode/starcoder2-15b', 'starcoder'],
  ['deepseek-ai/deepseek-coder-6.7b-instruct', 'coder'],
  ['meta/codellama-70b', 'codellama'],
  ['google/codegemma-7b', 'codegemma'],
  ['mistralai/codestral-22b-instruct-v0.1', 'codestral'],
  ['nvidia/nemoretriever-graphic-elements-v1', 'nemoretriever'],
  ['nvidia/llama-3.1-nemoguard-8b-topic-control', 'nemoguard'],
  ['google/shieldgemma-9b', 'shieldgemma'],
  ['nvidia/llama-3.2-nv-embedqa-1b-v1', 'embedqa'],
]

describe('readContextWindow', () => {
  it('reads max_model_len', () => {
    expect(readContextWindow({ max_model_len: 32768 })).toBe(32768)
  })

  it('reads meta.n_ctx', () => {
    expect(readContextWindow({ meta: { n_ctx: 65536 } })).toBe(65536)
  })

  it('prefers max_model_len when both are published', () => {
    expect(readContextWindow({ max_model_len: 32768, meta: { n_ctx: 65536 } })).toBe(32768)
  })

  it('tries meta.n_ctx when max_model_len is not a positive integer', () => {
    expect(readContextWindow({ max_model_len: 0, meta: { n_ctx: 65536 } })).toBe(65536)
  })

  it.each([0, -5, 1.5, '65536', null, 2 ** 53])('ignores %s in either field', (value) => {
    expect(readContextWindow({ max_model_len: value })).toBeUndefined()
    expect(readContextWindow({ meta: { n_ctx: value } })).toBeUndefined()
  })

  it('never reads context_length', () => {
    expect(readContextWindow({ context_length: 262144 })).toBeUndefined()
  })

  it.each([undefined, null, 'loaded', [65536]])('reads nothing from a meta of %s', (meta) => {
    expect(readContextWindow({ meta })).toBeUndefined()
  })

  it("reads a router's loaded model by n_ctx, past context_length and n_ctx_train", () => {
    expect(readContextWindow(ROUTER_CATALOG.data[0])).toBe(65536)
  })
})

describe('readToolCalling', () => {
  it("reads OpenRouter's supported_parameters: tools listed is true, absent is false", () => {
    expect(readToolCalling(OPENROUTER_CATALOG.data[0])).toBe(true)
    expect(readToolCalling(OPENROUTER_CATALOG.data[1])).toBe(false)
  })

  // Live OpenRouter rows list `tools` without `tool_choice` (amazon/nova-*), and the reverse is possible.
  it('reads `tools` alone as true and `tool_choice` alone as false', () => {
    expect(readToolCalling({ supported_parameters: ['max_tokens', 'tools'] })).toBe(true)
    expect(readToolCalling({ supported_parameters: ['tool_choice'] })).toBe(false)
  })

  it('reads an empty supported_parameters as no tool support', () => {
    expect(readToolCalling({ supported_parameters: [] })).toBe(false)
  })

  it("reads Mistral's capabilities.function_calling", () => {
    expect(readToolCalling(MISTRAL_ROW)).toBe(true)
    expect(readToolCalling({ ...MISTRAL_ROW, capabilities: { function_calling: false } })).toBe(
      false,
    )
  })

  it('takes supported_parameters over capabilities when a row publishes both', () => {
    expect(
      readToolCalling({
        supported_parameters: ['temperature'],
        capabilities: { function_calling: true },
      }),
    ).toBe(false)
  })

  it.each([
    ['no field', {}],
    ['supported_parameters that is not an array', { supported_parameters: 'tools' }],
    ['supported_parameters holding a non-string', { supported_parameters: ['tools', 1] }],
    ['a function_calling that is not a boolean', { capabilities: { function_calling: 'yes' } }],
    ['a capabilities that is not an object', { capabilities: ['function_calling'] }],
  ])('reads nothing from %s', (_label, raw) => {
    expect(readToolCalling(raw)).toBeUndefined()
  })

  it("reads nothing from a llama.cpp router's rows", () => {
    for (const row of ROUTER_CATALOG.data) expect(readToolCalling(row)).toBeUndefined()
  })
})

describe('fetchModelCatalog', () => {
  it('fetches GET {endpoint}/models and returns one entry per model', async () => {
    let calledUrl = ''
    const fetchImpl: typeof fetch = async (input) => {
      calledUrl = new Request(input).url
      return jsonResponse({ data: [{ id: 'model-a' }, { id: 'model-b' }] })
    }
    const entries = await fetchModelCatalog(provider, { fetchImpl })
    expect(calledUrl).toBe('http://localhost:1234/v1/models')
    expect(entries).toStrictEqual([{ id: 'model-a' }, { id: 'model-b' }])
  })

  it("carries each entry's published window, read from fields the schema doesn't name", async () => {
    const fetchImpl: typeof fetch = async () => jsonResponse(ROUTER_CATALOG)
    expect(await fetchModelCatalog(provider, { fetchImpl })).toStrictEqual([
      { id: 'Gemma4-26B-A4B-QAT-MTP', contextWindow: 65536 },
      { id: 'Gemma4-26B' },
    ])
  })

  it("carries each entry's published tool support, and none where a row publishes nothing", async () => {
    const fetchImpl: typeof fetch = async () =>
      jsonResponse({ data: [...OPENROUTER_CATALOG.data, { id: 'local-model' }] })
    expect(await fetchModelCatalog(provider, { fetchImpl })).toStrictEqual([
      { id: 'qwen/qwen3-32b', toolCalling: true },
      { id: 'sao10k/l3-euryale-70b', toolCalling: false },
      { id: 'local-model' },
    ])
  })

  it('sends a bearer auth header when an api key is set', async () => {
    let authHeader: string | null = null
    const fetchImpl: typeof fetch = async (input) => {
      authHeader = new Request(input).headers.get('authorization')
      return jsonResponse({ data: [] })
    }
    await fetchModelCatalog(provider, { fetchImpl })
    expect(authHeader).toBe('Bearer sk-local')
  })

  it('omits the auth header for a keyless endpoint', async () => {
    let hasAuth = true
    const fetchImpl: typeof fetch = async (input) => {
      hasAuth = new Request(input).headers.has('authorization')
      return jsonResponse({ data: [] })
    }
    await fetchModelCatalog({ ...provider, apiKey: '' }, { fetchImpl })
    expect(hasAuth).toBe(false)
  })

  it('flags an embed-shaped id on its entry', async () => {
    const fetchImpl: typeof fetch = async () =>
      jsonResponse({ data: [{ id: 'nomic-embed-text' }, { id: 'model-a' }] })
    expect(await fetchModelCatalog(provider, { fetchImpl })).toStrictEqual([
      { id: 'nomic-embed-text', embedding: true },
      { id: 'model-a' },
    ])
  })

  it('throws a clear error when the endpoint is missing', async () => {
    await expect(fetchModelCatalog({ ...provider, endpoint: undefined })).rejects.toThrow(
      /endpoint/,
    )
  })
})

describe('normalizeModelCatalog', () => {
  it("marks an entry carrying the id pattern's embedding as detected, leaves a chat model bare", () => {
    expect(
      normalizeModelCatalog([{ id: 'text-embedding-3-small', embedding: true }, { id: 'gpt-4o' }]),
    ).toEqual([
      { id: 'text-embedding-3-small', capabilities: { embedding: true } },
      { id: 'gpt-4o' },
    ])
  })

  it('runs no id pattern of its own: an embed-shaped id without the entry flag stays bare', () => {
    expect(normalizeModelCatalog([{ id: 'text-embedding-3-small' }])).toStrictEqual([
      { id: 'text-embedding-3-small' },
    ])
  })

  it('preserves a user-set override over a fresh detection pass', () => {
    const result = normalizeModelCatalog(
      [{ id: 'text-embedding-3-small', embedding: true }],
      [{ id: 'text-embedding-3-small', capabilities: { embedding: false } }],
    )
    expect(result).toEqual([{ id: 'text-embedding-3-small', capabilities: { embedding: false } }])
  })

  it('keeps other user-set capabilities while filling in the detected one', () => {
    const result = normalizeModelCatalog(
      [{ id: 'text-embedding-3-small', embedding: true }],
      [{ id: 'text-embedding-3-small', capabilities: { reasoning: true } }],
    )
    expect(result).toEqual([
      { id: 'text-embedding-3-small', capabilities: { reasoning: true, embedding: true } },
    ])
  })

  it('stores a published window on a model seen for the first time', () => {
    expect(normalizeModelCatalog([{ id: 'gemma', contextWindow: 65536 }])).toEqual([
      { id: 'gemma', capabilities: { contextWindow: 65536 } },
    ])
  })

  it('replaces a stored window with a freshly published one, keeping the other keys', () => {
    const result = normalizeModelCatalog(
      [{ id: 'gemma', contextWindow: 65536 }],
      [{ id: 'gemma', capabilities: { contextWindow: 32768, reasoning: true } }],
    )
    expect(result).toEqual([
      { id: 'gemma', capabilities: { reasoning: true, contextWindow: 65536 } },
    ])
  })

  it('keeps the stored window when the fetch publishes none, as for an unloaded router model', () => {
    const result = normalizeModelCatalog(
      [{ id: 'gemma' }],
      [{ id: 'gemma', capabilities: { contextWindow: 65536 } }],
    )
    expect(result).toStrictEqual([{ id: 'gemma', capabilities: { contextWindow: 65536 } }])
  })

  it('keeps a stored embedding: false over detection while taking the fresh window', () => {
    const result = normalizeModelCatalog(
      [{ id: 'text-embedding-3-small', contextWindow: 8192, embedding: true }],
      [{ id: 'text-embedding-3-small', capabilities: { embedding: false } }],
    )
    expect(result).toEqual([
      { id: 'text-embedding-3-small', capabilities: { embedding: false, contextWindow: 8192 } },
    ])
  })

  it.each([true, false])('stores a published toolCalling of %s on a model seen first', (flag) => {
    expect(normalizeModelCatalog([{ id: 'qwen', toolCalling: flag }])).toStrictEqual([
      { id: 'qwen', capabilities: { toolCalling: flag } },
    ])
  })

  // architecture.md → Detection: a catalog's value replaces the stored one, `false` included.
  it('replaces a stored toolCalling with a freshly published one, keeping the other keys', () => {
    const result = normalizeModelCatalog(
      [{ id: 'qwen', toolCalling: false }],
      [{ id: 'qwen', capabilities: { toolCalling: true, reasoning: true } }],
    )
    expect(result).toStrictEqual([
      { id: 'qwen', capabilities: { toolCalling: false, reasoning: true } },
    ])
  })

  it('keeps the stored toolCalling when the fetch publishes none', () => {
    const result = normalizeModelCatalog(
      [{ id: 'qwen' }],
      [{ id: 'qwen', capabilities: { toolCalling: false } }],
    )
    expect(result).toStrictEqual([{ id: 'qwen', capabilities: { toolCalling: false } }])
  })

  it('leaves toolCalling unset when neither the fetch nor the store has it', () => {
    expect(normalizeModelCatalog([{ id: 'qwen' }])).toStrictEqual([{ id: 'qwen' }])
  })

  it('stores published reasoning and structuredOutput on a model seen first', () => {
    expect(
      normalizeModelCatalog([{ id: 'm', reasoning: true, structuredOutput: false }]),
    ).toStrictEqual([{ id: 'm', capabilities: { reasoning: true, structuredOutput: false } }])
  })

  it('replaces stored reasoning and structuredOutput with freshly published ones, false included', () => {
    const result = normalizeModelCatalog(
      [{ id: 'm', reasoning: false, structuredOutput: true }],
      [
        {
          id: 'm',
          capabilities: { reasoning: true, structuredOutput: false, taggedBlockReliable: true },
        },
      ],
    )
    expect(result).toStrictEqual([
      {
        id: 'm',
        capabilities: { reasoning: false, structuredOutput: true, taggedBlockReliable: true },
      },
    ])
  })

  it('keeps the stored reasoning and structuredOutput when the fetch publishes none', () => {
    const result = normalizeModelCatalog(
      [{ id: 'm' }],
      [{ id: 'm', capabilities: { reasoning: true, structuredOutput: false } }],
    )
    expect(result).toStrictEqual([
      { id: 'm', capabilities: { reasoning: true, structuredOutput: false } },
    ])
  })

  it('keeps a probed dimension and taggedBlockReliable, which no fetch publishes', () => {
    const result = normalizeModelCatalog(
      [{ id: 'seed/narrative', contextWindow: 131072 }],
      [
        {
          id: 'seed/narrative',
          capabilities: { taggedBlockReliable: true, embeddingDim: 768, contextWindow: 65536 },
        },
      ],
    )
    expect(result).toStrictEqual([
      {
        id: 'seed/narrative',
        capabilities: { taggedBlockReliable: true, embeddingDim: 768, contextWindow: 131072 },
      },
    ])
  })

  it('yields a toolCalling the stored schema keeps', () => {
    const cachedModels = normalizeModelCatalog([{ id: 'qwen', toolCalling: false }])
    expect(providerInstanceSchema.partial().parse({ cachedModels }).cachedModels).toStrictEqual([
      { id: 'qwen', capabilities: { toolCalling: false } },
    ])
  })

  it('yields the new flags as the stored schema keeps them', () => {
    const cachedModels = normalizeModelCatalog([
      { id: 'm', reasoning: true, structuredOutput: false, embedding: true },
    ])
    expect(providerInstanceSchema.partial().parse({ cachedModels }).cachedModels).toStrictEqual([
      { id: 'm', capabilities: { embedding: true, reasoning: true, structuredOutput: false } },
    ])
  })

  it('yields capabilities the stored schema accepts, at the largest safe window', () => {
    const cachedModels = normalizeModelCatalog([{ id: 'm', contextWindow: 2 ** 53 - 1 }])
    expect(() => providerInstanceSchema.partial().parse({ cachedModels })).not.toThrow()
  })
})

describe('isEmbeddingId', () => {
  it.each(['text-embedding-3-small', 'nomic-ai/nomic-EMBED-text-v1.5', 'acme/nvembedder-1b'])(
    'reads %s as an embedding model',
    (id) => {
      expect(isEmbeddingId(id)).toBe(true)
    },
  )

  it.each(['gpt-4o', 'meta/llama-3.3-70b-instruct'])('reads %s as no embedding model', (id) => {
    expect(isEmbeddingId(id)).toBe(false)
  })
})

describe('dedupeCatalogEntries', () => {
  it('trims ids and drops empty ones', () => {
    expect(
      dedupeCatalogEntries([{ id: '  gpt-4o ' }, { id: '' }, { id: '   ' }, { id: 'o3' }]),
    ).toStrictEqual([{ id: 'gpt-4o' }, { id: 'o3' }])
  })

  it('folds a repeated id into its first entry, in first-seen order', () => {
    expect(
      dedupeCatalogEntries([
        { id: 'a', contextWindow: 1000, reasoning: true },
        { id: 'b' },
        { id: ' a', contextWindow: 2000, reasoning: false },
      ]),
    ).toStrictEqual([{ id: 'a', contextWindow: 1000, reasoning: true }, { id: 'b' }])
  })

  it("lets a later duplicate fill only the first entry's gaps, false included", () => {
    expect(
      dedupeCatalogEntries([
        { id: 'a', toolCalling: false },
        {
          id: 'a',
          toolCalling: true,
          contextWindow: 4096,
          structuredOutput: false,
          embedding: true,
        },
        { id: 'a', reasoning: true },
      ]),
    ).toStrictEqual([
      {
        id: 'a',
        toolCalling: false,
        contextWindow: 4096,
        structuredOutput: false,
        embedding: true,
        reasoning: true,
      },
    ])
  })
})

describe('nimKeepsModel', () => {
  it("keeps the 15 of NIM's 31 listed ids that generate text", () => {
    expect(NIM_LISTED_IDS.filter((id) => nimKeepsModel(id))).toStrictEqual(NIM_KEPT_IDS)
  })

  it.each(NIM_DROPPED_BY_PART)('drops %s, whose name holds the part %s', (id) => {
    expect(nimKeepsModel(id)).toBe(false)
  })

  it('excludes exactly the parts that table names', () => {
    expect([...NIM_EXCLUDED_PARTS].sort()).toStrictEqual(
      NIM_DROPPED_BY_PART.map(([, part]) => part).sort(),
    )
  })

  it.each([
    'bigcode/starcoder2-15b',
    'fastino/gliner2-pii',
    'nvidia/llama-3.1-nemoguard-8b-topic-control',
    'nvidia/llama-3.2-nv-embedqa-1b-v1',
    'nvidia/nv-embedqa-mistral-7b-v2',
  ])('drops %s, a compound name whole parts alone would let through', (id) => {
    expect(nimKeepsModel(id)).toBe(false)
  })

  it.each([
    'mistralai/mistral-medium-3-instruct',
    'infinitylabs/infinity-instruct-7b',
    'acme/videogame-narrator-8b',
    'acme/medley-70b',
  ])('keeps %s, whose parts only contain an excluded word', (id) => {
    expect(nimKeepsModel(id)).toBe(true)
  })

  it.each(['google/gemma-3-4b-it', 'nvidia/nemotron-3.5-bolt-e4b'])(
    'keeps %s: there is no size floor',
    (id) => {
      expect(nimKeepsModel(id)).toBe(true)
    },
  )

  it('reads parts case-insensitively', () => {
    expect(nimKeepsModel('NVIDIA/Embed-QA-4')).toBe(false)
  })
})
