import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest'

import { logger, type Logger } from '@/lib/diagnostics'

import gated from './__fixtures__/hf-api/gated.json'
import minilmListing from './__fixtures__/hf-api/minilm-listing.json'
import noGraph from './__fixtures__/hf-api/no-graph.json'
import sharded from './__fixtures__/hf-api/sharded.json'
import {
  hfInstallPlan,
  isValidModelId,
  parseHfModelInput,
  resolveHfModel,
  type ResolvedHfModel,
} from './hf-model'
import { HF_REQUEST_TIMEOUT_MS } from './hf-request'

const MINILM_SHA = minilmListing.sha
const MINILM_ORIGIN = 'https://huggingface.co/Xenova/all-MiniLM-L6-v2'

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  })
}

function fetchReturning(response: () => Response) {
  return vi.fn<typeof fetch>(async () => response())
}

async function resolvedModel(body: unknown, input = 'acme/any-model'): Promise<ResolvedHfModel> {
  const result = await resolveHfModel(
    input,
    fetchReturning(() => jsonResponse(body)),
  )
  if (!result.ok) throw new Error(`expected a resolved model, got ${result.failure.kind}`)
  return result.model
}

describe('isValidModelId', () => {
  it.each(['Xenova/all-MiniLM-L6-v2', 'a.b/c-d_e', 'BAAI/bge-small-en-v1.5'])(
    'accepts %s',
    (id) => {
      expect(isValidModelId(id)).toBe(true)
    },
  )

  it.each([
    'a/..',
    'a..b/c',
    '.a/b',
    'a/.b',
    'a./b',
    'a/b.',
    'a/b/c',
    'a b/c',
    'a',
    '/a',
    'a/',
    'a/b?c',
  ])('refuses %s', (id) => {
    expect(isValidModelId(id)).toBe(false)
  })
})

describe('parseHfModelInput', () => {
  it.each([
    ['Xenova/all-MiniLM-L6-v2', 'Xenova/all-MiniLM-L6-v2'],
    ['  Xenova/all-MiniLM-L6-v2 \n', 'Xenova/all-MiniLM-L6-v2'],
    ['https://huggingface.co/Xenova/all-MiniLM-L6-v2', 'Xenova/all-MiniLM-L6-v2'],
    ['http://www.huggingface.co/Xenova/all-MiniLM-L6-v2/', 'Xenova/all-MiniLM-L6-v2'],
    ['https://huggingface.co/Xenova/all-MiniLM-L6-v2/tree/main', 'Xenova/all-MiniLM-L6-v2'],
    ['https://huggingface.co/Xenova/all-MiniLM-L6-v2/tree/main/onnx', 'Xenova/all-MiniLM-L6-v2'],
    [
      'https://huggingface.co/Xenova/all-MiniLM-L6-v2/blob/main/README.md',
      'Xenova/all-MiniLM-L6-v2',
    ],
    [
      'https://huggingface.co/Xenova/all-MiniLM-L6-v2?library=transformers.js',
      'Xenova/all-MiniLM-L6-v2',
    ],
    ['https://huggingface.co/acme/tree', 'acme/tree'],
  ])('reads %j as %s', (input, id) => {
    expect(parseHfModelInput(input)).toEqual({ ok: true, id })
  })

  it.each([
    'Xenova/..',
    'Xenova/../secrets',
    '.hidden/model',
    'Xenova/model.',
    'Xenova/all-MiniLM-L6-v2/extra',
    'Xenova/all MiniLM',
    'https://huggingface.co/datasets/acme/corpus',
    'https://example.com/Xenova/all-MiniLM-L6-v2',
    '',
  ])('refuses %j', (input) => {
    expect(parseHfModelInput(input)).toEqual({ ok: false })
  })
})

describe('resolveHfModel — input the rule refuses', () => {
  it.each(['Xenova/..', '.hidden/model', 'Xenova/all-MiniLM-L6-v2/extra', 'Xenova/all MiniLM'])(
    'makes no request for %j',
    async (input) => {
      const fetchImpl = fetchReturning(() => jsonResponse(minilmListing))

      expect(await resolveHfModel(input, fetchImpl)).toEqual({
        ok: false,
        failure: { kind: 'not-found' },
      })
      expect(fetchImpl).not.toHaveBeenCalled()
    },
  )
})

describe('resolveHfModel — a MiniLM-shaped listing', () => {
  it('requests the listing with blob metadata for the id the input names', async () => {
    const fetchImpl = fetchReturning(() => jsonResponse(minilmListing))

    await resolveHfModel('https://huggingface.co/xenova/all-minilm-l6-v2/tree/main', fetchImpl)

    expect(fetchImpl).toHaveBeenCalledTimes(1)
    expect(fetchImpl.mock.calls[0][0]).toBe(
      'https://huggingface.co/api/models/xenova/all-minilm-l6-v2?blobs=true',
    )
  })

  it("takes the API's canonical id and commit, not the typed casing", async () => {
    const model = await resolvedModel(minilmListing, 'xenova/all-minilm-l6-v2')

    expect(model.id).toBe('Xenova/all-MiniLM-L6-v2')
    expect(model.revision).toBe(MINILM_SHA)
    expect(model.sourceUrl).toBe(MINILM_ORIGIN)
  })

  it('orders the graphs as D3 does: onnx/model.onnx, the quantized graph, then the rest by path', async () => {
    const model = await resolvedModel(minilmListing)

    expect(model.graphs.map((graph) => graph.repoPath)).toEqual([
      'onnx/model.onnx',
      'onnx/model_quantized.onnx',
      'onnx/model_bnb4.onnx',
      'onnx/model_fp16.onnx',
      'onnx/model_int8.onnx',
      'onnx/model_q4.onnx',
      'onnx/model_q4f16.onnx',
      'onnx/model_uint8.onnx',
    ])
  })

  it('saves a graph as model.onnx, fetched at the resolved commit and expected to match its LFS hash', async () => {
    const model = await resolvedModel(minilmListing)

    expect(model.graphs[1]).toEqual({
      repoPath: 'onnx/model_quantized.onnx',
      sizeBytes: 22_972_370,
      sidecars: [],
      graph: {
        url: `${MINILM_ORIGIN}/resolve/${MINILM_SHA}/onnx/model_quantized.onnx`,
        fileName: 'model.onnx',
        repoPath: 'onnx/model_quantized.onnx',
        expectedSha256: 'afdb6f1a0e45b715d0bb9b11772f032c399babd23bfc31fed1c170afc848bdb1',
        sizeBytes: 22_972_370,
      },
    })
  })

  it('plans the JSON files the listing publishes no SHA-256 for with a null expected hash (D5)', async () => {
    const model = await resolvedModel(minilmListing)

    expect(model.coreFiles).toEqual([
      {
        url: `${MINILM_ORIGIN}/resolve/${MINILM_SHA}/config.json`,
        fileName: 'config.json',
        repoPath: 'config.json',
        expectedSha256: null,
        sizeBytes: 650,
      },
      {
        url: `${MINILM_ORIGIN}/resolve/${MINILM_SHA}/tokenizer.json`,
        fileName: 'tokenizer.json',
        repoPath: 'tokenizer.json',
        expectedSha256: null,
        sizeBytes: 711_661,
      },
      {
        url: `${MINILM_ORIGIN}/resolve/${MINILM_SHA}/tokenizer_config.json`,
        fileName: 'tokenizer_config.json',
        repoPath: 'tokenizer_config.json',
        expectedSha256: null,
        sizeBytes: 366,
      },
    ])
  })

  it('pins every planned URL to the resolved commit, never main', async () => {
    const model = await resolvedModel(minilmListing)
    const urls = model.graphs.flatMap((graph) => hfInstallPlan(model, graph)).map((row) => row.url)

    expect(urls.length).toBeGreaterThan(0)
    for (const url of urls) {
      expect(url).toContain(`/resolve/${MINILM_SHA}/`)
      expect(url).not.toContain('/main/')
    }
  })

  it('prefers a root model.onnx over the onnx/ graphs', async () => {
    const withRoot = {
      ...minilmListing,
      siblings: [
        ...minilmListing.siblings,
        { rfilename: 'model.onnx', size: 100, lfs: { sha256: 'c'.repeat(64), size: 100 } },
      ],
    }

    const model = await resolvedModel(withRoot)

    expect(model.graphs[0].repoPath).toBe('model.onnx')
    expect(model.graphs[0].graph.url).toBe(`${MINILM_ORIGIN}/resolve/${MINILM_SHA}/model.onnx`)
  })

  it('ignores a graph nested deeper than onnx/', async () => {
    const nested = {
      ...noGraph,
      siblings: [...noGraph.siblings, { rfilename: 'onnx/fp32/model.onnx', size: 100 }],
    }

    expect(
      await resolveHfModel(
        'acme/x',
        fetchReturning(() => jsonResponse(nested)),
      ),
    ).toEqual({
      ok: false,
      failure: { kind: 'validation-failed', missingFiles: ['model.onnx'] },
    })
  })
})

describe('resolveHfModel — sharded graphs', () => {
  it("joins each graph's own sidecars and ignores another graph's", async () => {
    const model = await resolvedModel(sharded)
    const sidecarNames = (repoPath: string) =>
      model.graphs.find((graph) => graph.repoPath === repoPath)?.sidecars.map((row) => row.fileName)

    expect(model.graphs.map((graph) => graph.repoPath)).toEqual([
      'onnx/model.onnx',
      'onnx/model_quantized.onnx',
      'onnx/model_fp16.onnx',
    ])
    expect(sidecarNames('onnx/model.onnx')).toEqual(['model.onnx_data'])
    expect(sidecarNames('onnx/model_quantized.onnx')).toEqual(['model_quantized.onnx_data'])
    expect(sidecarNames('onnx/model_fp16.onnx')).toEqual([
      'model_fp16.onnx_data',
      'model_fp16.onnx_data_1',
    ])
  })

  it('joins only `_data` and `_data_<n>` beside a graph, not another file sharing the prefix', async () => {
    const withStray = {
      ...sharded,
      siblings: [
        ...sharded.siblings,
        { rfilename: 'onnx/model.onnx_data.bak', size: 10 },
        { rfilename: 'onnx/model.onnx_data_old', size: 10 },
      ],
    }

    const model = await resolvedModel(withStray)

    expect(model.graphs[0].sidecars.map((row) => row.fileName)).toEqual(['model.onnx_data'])
  })

  it('sizes each graph option as the graph plus its sidecars', async () => {
    const model = await resolvedModel(sharded)

    expect(model.graphs.map((graph) => graph.sizeBytes)).toEqual([
      1_200_480_000, 300_460_000, 600_470_000,
    ])
  })

  it('plans the graph as model.onnx, its sidecars under their own names, then the JSON files, LFS ones hashed', async () => {
    const model = await resolvedModel(sharded)
    const fp16 = model.graphs[2]

    expect(
      hfInstallPlan(model, fp16).map((row) => [row.fileName, row.repoPath, row.expectedSha256]),
    ).toEqual([
      ['model.onnx', 'onnx/model_fp16.onnx', '6'.repeat(64)],
      ['model_fp16.onnx_data', 'onnx/model_fp16.onnx_data', '7'.repeat(64)],
      ['model_fp16.onnx_data_1', 'onnx/model_fp16.onnx_data_1', '8'.repeat(64)],
      ['config.json', 'config.json', null],
      ['tokenizer.json', 'tokenizer.json', 'b'.repeat(64)],
      ['tokenizer_config.json', 'tokenizer_config.json', null],
    ])
  })
})

describe('resolveHfModel — refusals', () => {
  it.each([401, 404])(
    'reads a %i as not found (absent, or private to a client with no token)',
    async (status) => {
      const result = await resolveHfModel(
        'acme/missing',
        fetchReturning(() => jsonResponse({ error: 'Invalid username or password.' }, status)),
      )

      expect(result).toEqual({ ok: false, failure: { kind: 'not-found' } })
    },
  )

  it('reads a 429 as rate limited, naming the status', async () => {
    const result = await resolveHfModel(
      'acme/x',
      fetchReturning(
        () => new Response('slow down', { status: 429, statusText: 'Too Many Requests' }),
      ),
    )

    expect(result).toEqual({
      ok: false,
      failure: { kind: 'rate-limited', message: 'HTTP 429 Too Many Requests' },
    })
  })

  it.each([
    [403, 'Forbidden'],
    [451, 'Unavailable For Legal Reasons'],
  ])('reads a %i as refused, naming the status', async (status, statusText) => {
    const result = await resolveHfModel(
      'acme/x',
      fetchReturning(() => new Response('no', { status, statusText })),
    )

    expect(result).toEqual({
      ok: false,
      failure: { kind: 'refused', message: `HTTP ${status} ${statusText}` },
    })
  })

  it('reads a 5xx as unreachable, naming the status', async () => {
    const result = await resolveHfModel(
      'acme/x',
      fetchReturning(
        () => new Response('oops', { status: 503, statusText: 'Service Unavailable' }),
      ),
    )

    expect(result).toEqual({
      ok: false,
      failure: { kind: 'unreachable', message: 'HTTP 503 Service Unavailable' },
    })
  })

  it('reads a network error as unreachable, with its message', async () => {
    const fetchImpl = vi.fn<typeof fetch>(async () => {
      throw new TypeError('Failed to fetch')
    })

    expect(await resolveHfModel('acme/x', fetchImpl)).toEqual({
      ok: false,
      failure: { kind: 'unreachable', message: 'Failed to fetch' },
    })
  })

  it('times out a 200 whose body never ends as unreachable', async () => {
    vi.useFakeTimers()
    try {
      // Like a real fetch, an abort on the request's signal errors its body stream.
      const fetchImpl = vi.fn<typeof fetch>(async (_url, init) => {
        const body = new ReadableStream<Uint8Array>({
          start(stream) {
            stream.enqueue(new TextEncoder().encode('{"id":'))
            init?.signal?.addEventListener('abort', () => stream.error(new Error('aborted')))
          },
        })
        return new Response(body, { status: 200 })
      })
      let outcome: unknown = null
      void resolveHfModel('acme/x', fetchImpl).then((result) => {
        outcome = result
      })

      await vi.advanceTimersByTimeAsync(15_000)

      expect(outcome).toEqual({ ok: false, failure: { kind: 'unreachable', message: 'aborted' } })
    } finally {
      vi.useRealTimers()
    }
  })

  it('reads a listing it cannot parse as unreachable', async () => {
    const result = await resolveHfModel(
      'acme/x',
      fetchReturning(() => jsonResponse({ id: 'acme/x' })),
    )

    expect(result.ok).toBe(false)
    if (!result.ok) expect(result.failure.kind).toBe('unreachable')
  })

  it.each(['not-a-hash', 'a'.repeat(63), 'g'.repeat(64), ''])(
    'reads a published LFS hash %j that is not 64 hex characters as an unreadable listing',
    async (sha256) => {
      const malformed = {
        ...minilmListing,
        siblings: minilmListing.siblings.map((sibling) =>
          sibling.rfilename === 'onnx/model_quantized.onnx'
            ? { ...sibling, lfs: { ...sibling.lfs, sha256 } }
            : sibling,
        ),
      }

      const result = await resolveHfModel(
        'acme/x',
        fetchReturning(() => jsonResponse(malformed)),
      )

      expect(result).toEqual({
        ok: false,
        failure: {
          kind: 'unreachable',
          message: 'Hugging Face returned a model listing this app cannot read',
        },
      })
    },
  )

  it('refuses a gated repo, though it lists its files, before validating them', async () => {
    const result = await resolveHfModel(
      'meta-llama/Llama-3.1-8B',
      fetchReturning(() => jsonResponse(gated)),
    )

    expect(result).toEqual({ ok: false, failure: { kind: 'gated' } })
  })

  it('names model.onnx when no graph sits at the root or under onnx/', async () => {
    const result = await resolveHfModel(
      'acme/x',
      fetchReturning(() => jsonResponse(noGraph)),
    )

    expect(result).toEqual({
      ok: false,
      failure: { kind: 'validation-failed', missingFiles: ['model.onnx'] },
    })
  })

  it('names every missing file in one result', async () => {
    const stripped = {
      ...noGraph,
      siblings: noGraph.siblings.filter(
        (sibling) =>
          sibling.rfilename !== 'config.json' && sibling.rfilename !== 'tokenizer_config.json',
      ),
    }

    const result = await resolveHfModel(
      'acme/x',
      fetchReturning(() => jsonResponse(stripped)),
    )

    expect(result).toEqual({
      ok: false,
      failure: {
        kind: 'validation-failed',
        missingFiles: ['model.onnx', 'config.json', 'tokenizer_config.json'],
      },
    })
  })

  it('names a missing core file when a graph exists', async () => {
    const noTokenizer = {
      ...minilmListing,
      siblings: minilmListing.siblings.filter((sibling) => sibling.rfilename !== 'tokenizer.json'),
    }

    const result = await resolveHfModel(
      'acme/x',
      fetchReturning(() => jsonResponse(noTokenizer)),
    )

    expect(result).toEqual({
      ok: false,
      failure: { kind: 'validation-failed', missingFiles: ['tokenizer.json'] },
    })
  })

  it("refuses a sidecar whose on-disk name main's file-name rule rejects", async () => {
    const odd = {
      ...minilmListing,
      siblings: [
        ...minilmListing.siblings,
        { rfilename: 'onnx/my model.onnx', size: 10 },
        { rfilename: 'onnx/my model.onnx_data', size: 10 },
      ],
    }

    const result = await resolveHfModel(
      'acme/x',
      fetchReturning(() => jsonResponse(odd)),
    )

    expect(result).toEqual({
      ok: false,
      failure: { kind: 'invalid-file-name', fileName: 'my model.onnx_data' },
    })
  })
})

describe('resolveHfModel — what it takes from the listing', () => {
  const UNREADABLE = {
    ok: false,
    failure: {
      kind: 'unreachable',
      message: 'Hugging Face returned a model listing this app cannot read',
    },
  }

  it.each(['a/b/c', '../x', 'acme/..'])(
    'refuses a listing whose canonical id is %j, an id the app would not take',
    async (id) => {
      const result = await resolveHfModel(
        'acme/x',
        fetchReturning(() => jsonResponse({ ...minilmListing, id })),
      )

      expect(result).toEqual(UNREADABLE)
    },
  )

  it.each(['main', MINILM_SHA.slice(0, 39), MINILM_SHA.toUpperCase()])(
    'refuses a listing whose sha %j is no full lowercase commit, so nothing pins a branch',
    async (sha) => {
      const result = await resolveHfModel(
        'acme/x',
        fetchReturning(() => jsonResponse({ ...minilmListing, sha })),
      )

      expect(result).toEqual(UNREADABLE)
    },
  )

  it('encodes each segment of a repo path in its URL, keeping the slashes', async () => {
    const odd = {
      ...noGraph,
      siblings: [...noGraph.siblings, { rfilename: 'onnx/model#v2.onnx', size: 100 }],
    }

    const model = await resolvedModel(odd)

    expect(model.graphs[0].graph.url).toBe(
      `https://huggingface.co/${noGraph.id}/resolve/${noGraph.sha}/onnx/model%23v2.onnx`,
    )
  })

  it('expects an uppercase published LFS hash in lowercase', async () => {
    const upper = 'ABCDEF0123456789'.repeat(4)
    const listing = {
      ...noGraph,
      siblings: [
        ...noGraph.siblings,
        { rfilename: 'onnx/model.onnx', size: 100, lfs: { sha256: upper, size: 100 } },
      ],
    }

    const model = await resolvedModel(listing)

    expect(model.graphs[0].graph.expectedSha256).toBe(upper.toLowerCase())
  })
})

// Like a real fetch, an abort on the request's signal errors its body stream.
function stalledBody(signal: AbortSignal | null | undefined): ReadableStream<Uint8Array> {
  return new ReadableStream<Uint8Array>({
    start(stream) {
      stream.enqueue(new TextEncoder().encode('{"id":'))
      signal?.addEventListener('abort', () => stream.error(new Error('aborted')))
    },
  })
}

describe('resolveHfModel — what it logs', () => {
  const LISTING_URL = 'https://huggingface.co/api/models/acme/x?blobs=true'
  const UNREADABLE_MESSAGE = 'Hugging Face returned a model listing this app cannot read'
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

  it('logs nothing for a listing it resolves', async () => {
    const result = await resolveHfModel(
      'acme/x',
      fetchReturning(() => jsonResponse(minilmListing)),
    )

    expect(result.ok).toBe(true)
    expect(hfFailures()).toEqual([])
  })

  it.each([
    [500, 'Internal Server Error', 'unreachable'],
    [429, 'Too Many Requests', 'rate-limited'],
    [403, 'Forbidden', 'refused'],
    [451, 'Unavailable For Legal Reasons', 'refused'],
  ] as const)(
    'logs a listing answered %i %s with its URL, and still answers %s',
    async (status, statusText, kind) => {
      const result = await resolveHfModel(
        'acme/x',
        fetchReturning(() => new Response('no', { status, statusText })),
      )

      expect(result).toEqual({
        ok: false,
        failure: { kind, message: `HTTP ${status} ${statusText}` },
      })
      expect(hfFailures()).toEqual([{ url: LISTING_URL, status }])
    },
  )

  it.each([401, 404])(
    'logs nothing for a listing answered %i, which reads as not found',
    async (status) => {
      const result = await resolveHfModel(
        'acme/x',
        fetchReturning(() => jsonResponse({ error: 'Invalid username or password.' }, status)),
      )

      expect(result).toEqual({ ok: false, failure: { kind: 'not-found' } })
      expect(hfFailures()).toEqual([])
    },
  )

  it('logs a listing request that fails with its message, and still answers unreachable', async () => {
    const fetchImpl = vi.fn<typeof fetch>(async () => {
      throw new TypeError('Failed to fetch')
    })

    expect(await resolveHfModel('acme/x', fetchImpl)).toEqual({
      ok: false,
      failure: { kind: 'unreachable', message: 'Failed to fetch' },
    })
    expect(hfFailures()).toEqual([{ url: LISTING_URL, error: 'Failed to fetch' }])
  })

  it('logs a fetch that throws synchronously once, leaves no timer and answers unreachable', async () => {
    vi.useFakeTimers()
    const fetchImpl = vi.fn<typeof fetch>(() => {
      throw new TypeError('sync boom')
    })

    expect(await resolveHfModel('acme/x', fetchImpl)).toEqual({
      ok: false,
      failure: { kind: 'unreachable', message: 'sync boom' },
    })
    expect(vi.getTimerCount()).toBe(0)
    expect(hfFailures()).toEqual([{ url: LISTING_URL, error: 'sync boom' }])
  })

  it('logs a listing body it cannot parse with the message it answers', async () => {
    const result = await resolveHfModel(
      'acme/x',
      fetchReturning(() => new Response('not json', { status: 200 })),
    )

    if (result.ok || result.failure.kind !== 'unreachable') {
      throw new Error(`expected unreachable, got ${JSON.stringify(result)}`)
    }
    expect(hfFailures()).toEqual([{ url: LISTING_URL, error: result.failure.message }])
  })

  it.each([
    ['a listing missing its fields', { id: 'acme/x' }],
    ['a listing naming an id the rule refuses', { ...minilmListing, id: 'a/b/c' }],
  ])('logs %s as a listing it cannot read', async (_what, body) => {
    const result = await resolveHfModel(
      'acme/x',
      fetchReturning(() => jsonResponse(body)),
    )

    expect(result).toEqual({
      ok: false,
      failure: { kind: 'unreachable', message: UNREADABLE_MESSAGE },
    })
    expect(hfFailures()).toEqual([{ url: LISTING_URL, error: UNREADABLE_MESSAGE }])
  })

  it('logs a listing body that never ends once the timer fires', async () => {
    vi.useFakeTimers()
    const fetchImpl = vi.fn<typeof fetch>(
      async (_url, init) => new Response(stalledBody(init?.signal), { status: 200 }),
    )
    let outcome: unknown = 'pending'
    void resolveHfModel('acme/x', fetchImpl).then((result) => {
      outcome = result
    })

    await vi.advanceTimersByTimeAsync(HF_REQUEST_TIMEOUT_MS)

    expect(outcome).toEqual({ ok: false, failure: { kind: 'unreachable', message: 'aborted' } })
    expect(hfFailures()).toEqual([{ url: LISTING_URL, error: 'timed out after 15000 ms' }])
  })
})
