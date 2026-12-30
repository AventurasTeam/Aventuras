import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest'

import type { CatalogEntry } from '@/components/compounds/embedder-download-dialog-machine'
import { logger, type Logger } from '@/lib/diagnostics'

import { HfStatusError } from './failure'
import { HF_REQUEST_TIMEOUT_MS } from './hf-request'
import { fetchModelCard } from './model-card'
import { hfFailures, stalledBody } from '../__tests__/hf-request-fakes'

const entry: CatalogEntry = {
  id: 'Xenova/all-MiniLM-L6-v2',
  displayName: 'MiniLM-L6 (lightweight)',
  source: 'https://huggingface.co/Xenova/all-MiniLM-L6-v2',
  revision: 'abc123def456',
  sizeBytes: 25_000_000,
  files: ['model.onnx', 'tokenizer.json', 'tokenizer_config.json'],
}

const README = `---
license: apache-2.0
tags:
  - sentence-similarity
---

# MiniLM-L6

Apache 2.0 licensed. Some model-card body text.
`

const LICENSE_MD = `---
title: Apache License 2.0
spdx-id: Apache-2.0
---

Apache License
Version 2.0, January 2004
`

function jsonResponse(body: unknown, init?: ResponseInit): Response {
  return new Response(JSON.stringify(body), {
    status: 200,
    headers: { 'content-type': 'application/json' },
    ...init,
  })
}

function textResponse(body: string, init?: ResponseInit): Response {
  return new Response(body, { status: 200, ...init })
}

/** Routes the three fetch targets; override any of them per test. */
function stubFetch(overrides?: {
  api?: () => Response | Promise<Response>
  license?: () => Response | Promise<Response>
  readme?: () => Response | Promise<Response>
}) {
  const fetchMock = vi.fn(async (url: string) => {
    if (url.includes('/api/models/')) {
      return overrides?.api?.() ?? jsonResponse({ cardData: { license: 'apache-2.0' } })
    }
    if (url.includes('/datasets/choosealicense/licenses/')) {
      return overrides?.license?.() ?? textResponse(LICENSE_MD)
    }
    return overrides?.readme?.() ?? textResponse(README)
  })
  vi.stubGlobal('fetch', fetchMock)
  return fetchMock
}

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('fetchModelCard — catalog path', () => {
  it('builds ModelMeta from the catalog entry, not the API response', async () => {
    stubFetch()

    const result = await fetchModelCard({ kind: 'catalog', entry })

    expect(result.meta).toEqual({
      displayName: entry.displayName,
      source: entry.source,
      revision: entry.revision,
      sizeBytes: entry.sizeBytes,
      fileCount: entry.files.length,
    })
  })

  it('standard tag: renders real license text from the pinned choosealicense dataset', async () => {
    stubFetch()

    const result = await fetchModelCard({ kind: 'catalog', entry })

    expect(result.licenseKind).toBe('license')
    expect(result.licenseName).toBe('Apache License 2.0')
    expect(result.licenseText).not.toMatch(/^---/)
    expect(result.licenseText).toContain('Apache License')
    expect(result.licenseText).toContain('Version 2.0, January 2004')
    expect(result.licenseLink).toBeUndefined()
  })

  it('proprietary tag (dataset 404): falls back to the model card with frontmatter stripped', async () => {
    stubFetch({
      api: () => jsonResponse({ cardData: { license: 'gemma' } }),
      license: () => new Response('not found', { status: 404 }),
    })

    const result = await fetchModelCard({ kind: 'catalog', entry })

    expect(result.licenseKind).toBe('model-card')
    expect(result.licenseName).toBe('gemma')
    expect(result.licenseText).not.toContain('license: apache-2.0')
    expect(result.licenseText).toContain('# MiniLM-L6')
  })

  // The tag is the repo owner's text: a path or a query in it would fetch, and show as the
  // license, a file of their choosing.
  it.each(['../../../../../../acme/repo/raw/main/mit', 'mit/../x', 'mit?x=', 'mit#x', 'a b', '..'])(
    "shows the model card for a license tag that isn't a plain slug: %s",
    async (license) => {
      const fetchMock = stubFetch({
        api: () => jsonResponse({ cardData: { license } }),
        license: () => textResponse(LICENSE_MD),
        readme: () => textResponse(README),
      })

      const result = await fetchModelCard({ kind: 'catalog', entry })

      expect(result.licenseKind).toBe('model-card')
      expect(result.licenseText).toContain('Some model-card body text.')
      expect(fetchMock.mock.calls.map(([url]) => url)).toEqual([
        expect.stringContaining('/api/models/'),
        expect.stringContaining('/README.md'),
      ])
    },
  )

  it.each(['apache-2.0', 'lppl-1.3c', '0bsd', 'llama3.1', 'bigscience-openrail-m', 'MIT'])(
    'asks the dataset for a plain tag: %s',
    async (license) => {
      const fetchMock = stubFetch({ api: () => jsonResponse({ cardData: { license } }) })

      const result = await fetchModelCard({ kind: 'catalog', entry })

      expect(result.licenseKind).toBe('license')
      expect(fetchMock.mock.lastCall?.[0]).toMatch(
        new RegExp(`/datasets/choosealicense/licenses/raw/[^/]+/markdown/${license}\\.md$`),
      )
    },
  )

  it('license:other — skips the dataset, uses license_name and carries license_link', async () => {
    const fetchMock = stubFetch({
      api: () =>
        jsonResponse({
          cardData: {
            license: 'other',
            license_name: 'acme-community',
            license_link: 'https://example.com/terms',
          },
        }),
    })

    const result = await fetchModelCard({ kind: 'catalog', entry })

    expect(result.licenseKind).toBe('model-card')
    expect(result.licenseName).toBe('acme-community')
    expect(result.licenseLink).toBe('https://example.com/terms')
    const urls = fetchMock.mock.calls.map(([url]: [string]) => url)
    expect(urls.some((u) => u.includes('choosealicense'))).toBe(false)
  })

  function otherLicenseLinking(link: string) {
    return stubFetch({
      api: () =>
        jsonResponse({
          cardData: { license: 'other', license_name: 'acme-community', license_link: link },
        }),
    })
  }

  it.each([
    ['LICENSE', 'LICENSE'],
    ['LICENSE.md', 'LICENSE.md'],
    ['./LICENSE', 'LICENSE'],
    ['legal/TERMS OF USE#1.md', 'legal/TERMS%20OF%20USE%231.md'],
  ])(
    'opens a repo-relative license_link %j in the repo at the pinned revision',
    async (link, path) => {
      otherLicenseLinking(link)

      const result = await fetchModelCard({ kind: 'catalog', entry })

      expect(result.licenseLink).toBe(
        `https://huggingface.co/${entry.id}/blob/${entry.revision}/${path}`,
      )
    },
  )

  it.each([
    'mailto:legal@acme.example',
    'javascript:alert(1)',
    '../other/LICENSE',
    '//evil.example/x',
  ])(
    'leaves %j as it is, for the dialog to refuse, rather than make it a repo link',
    async (link) => {
      otherLicenseLinking(link)

      const result = await fetchModelCard({ kind: 'catalog', entry })

      expect(result.licenseLink).toBe(link)
    },
  )

  it('licenseName is empty when the model card has no declared license', async () => {
    stubFetch({ api: () => jsonResponse({}) })

    const result = await fetchModelCard({ kind: 'catalog', entry })
    expect(result.licenseKind).toBe('model-card')
    expect(result.licenseName).toBe('')
  })

  it('requests the pinned model revision and the pinned license-dataset revision', async () => {
    const fetchMock = stubFetch()

    await fetchModelCard({ kind: 'catalog', entry })

    const urls = fetchMock.mock.calls.map(([url]: [string]) => url)
    expect(urls).toEqual(
      expect.arrayContaining([
        `https://huggingface.co/api/models/${entry.id}/revision/${entry.revision}`,
        `https://huggingface.co/${entry.id}/raw/${entry.revision}/README.md`,
        expect.stringMatching(
          /datasets\/choosealicense\/licenses\/raw\/[0-9a-f]{40}\/markdown\/apache-2\.0\.md$/,
        ),
      ]),
    )
  })

  it('rejects when the license-dataset fetch fails with a non-404 — no silent model-card swap', async () => {
    stubFetch({ license: () => new Response('oops', { status: 500 }) })

    await expect(fetchModelCard({ kind: 'catalog', entry })).rejects.toThrow(/500/)
  })

  it('rejects with a useful message on a metadata 404', async () => {
    stubFetch({ api: () => new Response('not found', { status: 404 }) })

    await expect(fetchModelCard({ kind: 'catalog', entry })).rejects.toThrow(/404/)
  })

  it('propagates a network rejection', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        throw new TypeError('Failed to fetch')
      }),
    )

    await expect(fetchModelCard({ kind: 'catalog', entry })).rejects.toThrow(/Failed to fetch/)
  })
})

const HF_SHA = '5090578d9565bb06545b4552f76e6bc2c93e4a66'

const hfSource = {
  kind: 'hf-id' as const,
  id: 'acme/sharded-embedder',
  revision: HF_SHA,
  sourceUrl: 'https://huggingface.co/acme/sharded-embedder',
  sizeBytes: 1_221_000_000,
  fileCount: 5,
}

describe('fetchModelCard — hf-id path', () => {
  it('builds ModelMeta from the resolved source', async () => {
    stubFetch()

    const result = await fetchModelCard(hfSource)

    expect(result.meta).toEqual({
      displayName: 'acme/sharded-embedder',
      source: 'https://huggingface.co/acme/sharded-embedder',
      revision: HF_SHA,
      sizeBytes: 1_221_000_000,
      fileCount: 5,
    })
  })

  it('requests the card and the README at the resolved commit, never main', async () => {
    const fetchMock = stubFetch()

    await fetchModelCard(hfSource)

    const urls = fetchMock.mock.calls.map(([url]: [string]) => url)
    expect(urls).toEqual(
      expect.arrayContaining([
        `https://huggingface.co/api/models/acme/sharded-embedder/revision/${HF_SHA}`,
        `https://huggingface.co/acme/sharded-embedder/raw/${HF_SHA}/README.md`,
      ]),
    )
    expect(urls.some((url) => url.includes('/main'))).toBe(false)
  })

  it('opens a repo-relative license_link at the resolved commit', async () => {
    stubFetch({
      api: () => jsonResponse({ cardData: { license: 'other', license_link: 'LICENSE.md' } }),
    })

    const result = await fetchModelCard(hfSource)

    expect(result.licenseLink).toBe(
      `https://huggingface.co/acme/sharded-embedder/blob/${HF_SHA}/LICENSE.md`,
    )
  })

  it('renders a card with no license as a model card with an empty license name', async () => {
    stubFetch({
      api: () => jsonResponse({ cardData: {} }),
      readme: () => textResponse('# Tiny embedder\n\nTrained in-house.'),
    })

    const result = await fetchModelCard(hfSource)

    expect(result).toEqual({
      meta: expect.objectContaining({ displayName: 'acme/sharded-embedder' }),
      licenseKind: 'model-card',
      licenseName: '',
      licenseText: '# Tiny embedder\n\nTrained in-house.',
    })
  })

  it('takes the first entry of a list-valued license', async () => {
    const fetchMock = stubFetch({
      api: () => jsonResponse({ cardData: { license: ['mit', 'apache-2.0'] } }),
    })

    await fetchModelCard(hfSource)

    const urls = fetchMock.mock.calls.map(([url]: [string]) => url)
    expect(urls.some((url) => url.endsWith('/markdown/mit.md'))).toBe(true)
    expect(urls.some((url) => url.endsWith('/markdown/apache-2.0.md'))).toBe(false)
  })

  it('reads a missing README as an empty card, not a failure', async () => {
    stubFetch({
      api: () => jsonResponse({ cardData: {} }),
      readme: () => new Response('Entry not found', { status: 404 }),
    })

    await expect(fetchModelCard(hfSource)).resolves.toMatchObject({
      licenseKind: 'model-card',
      licenseName: '',
      licenseText: '',
    })
  })

  it('still rejects a README fetch that fails with a non-404', async () => {
    stubFetch({ readme: () => new Response('oops', { status: 500 }) })

    await expect(fetchModelCard(hfSource)).rejects.toThrow(/500/)
  })

  it.each([
    ['card metadata', 429, 'api'],
    ['card metadata', 403, 'api'],
    ['README', 451, 'readme'],
    ['license text', 429, 'license'],
  ] as const)(
    'rejects a %s fetch answered %i with its status attached',
    async (_what, status, target) => {
      stubFetch({ [target]: () => new Response('no', { status }) })

      const thrown = await fetchModelCard(hfSource).catch((error: unknown) => error)

      expect(thrown).toBeInstanceOf(HfStatusError)
      expect(thrown).toMatchObject({ status, message: expect.stringContaining(String(status)) })
    },
  )
})

describe('fetchModelCard — failed requests', () => {
  const METADATA_URL = `https://huggingface.co/api/models/acme/sharded-embedder/revision/${HF_SHA}`
  const README_URL = `https://huggingface.co/acme/sharded-embedder/raw/${HF_SHA}/README.md`
  const LICENSE_URL = expect.stringMatching(
    /\/datasets\/choosealicense\/licenses\/raw\/[0-9a-f]{40}\/markdown\/apache-2\.0\.md$/,
  )
  let warn: MockInstance<Logger['warn']>

  beforeEach(() => {
    warn = vi.spyOn(logger, 'warn').mockImplementation(() => {})
  })

  afterEach(() => {
    warn.mockRestore()
    vi.useRealTimers()
  })

  it.each([
    ['card metadata', 401, 'api', METADATA_URL],
    ['card metadata', 403, 'api', METADATA_URL],
    ['card metadata', 429, 'api', METADATA_URL],
    ['card metadata', 500, 'api', METADATA_URL],
    ['README', 451, 'readme', README_URL],
    ['README', 500, 'readme', README_URL],
    ['license text', 429, 'license', LICENSE_URL],
    ['license text', 500, 'license', LICENSE_URL],
  ] as const)(
    'logs a %s fetch answered %i with its URL, and still rejects with an HfStatusError',
    async (_what, status, target, url) => {
      stubFetch({ [target]: () => new Response('oops', { status }) })

      const thrown = await fetchModelCard(hfSource).catch((error: unknown) => error)

      expect(thrown).toBeInstanceOf(HfStatusError)
      expect(thrown).toMatchObject({ status })
      expect(hfFailures(warn)).toEqual([{ url, status }])
    },
  )

  it.each([
    ['card metadata', 'api', METADATA_URL, 'model source'],
    ['README', 'readme', README_URL, 'model source'],
    ['license text', 'license', LICENSE_URL, 'license source'],
  ] as const)(
    'logs a %s fetch that fails with its URL and message, and rejects as unreachable',
    async (_what, target, url, source) => {
      stubFetch({
        [target]: () => {
          throw new TypeError('Failed to fetch')
        },
      })

      const thrown = await fetchModelCard(hfSource).catch((error: unknown) => error)

      expect(thrown).not.toBeInstanceOf(HfStatusError)
      expect(thrown).toMatchObject({ message: `Couldn't reach the ${source}: Failed to fetch` })
      expect(hfFailures(warn)).toEqual([{ url, error: 'Failed to fetch' }])
    },
  )

  it.each([
    ['card metadata', 'api', 'Model-card metadata fetch failed: 429 Too Many Requests'],
    ['README', 'readme', 'Model card README fetch failed: 429 Too Many Requests'],
    ['license text', 'license', 'License text fetch failed: 429 Too Many Requests'],
  ] as const)(
    'names the %s request in the error a refusal throws',
    async (_what, target, message) => {
      stubFetch({
        [target]: () => new Response('no', { status: 429, statusText: 'Too Many Requests' }),
      })

      await expect(fetchModelCard(hfSource)).rejects.toMatchObject({ message })
    },
  )

  it('logs card metadata answered 404, a failure for that request alone', async () => {
    stubFetch({ api: () => new Response('not found', { status: 404 }) })

    const thrown = await fetchModelCard(hfSource).catch((error: unknown) => error)

    expect(thrown).toBeInstanceOf(HfStatusError)
    expect(thrown).toMatchObject({ status: 404 })
    expect(hfFailures(warn)).toEqual([{ url: METADATA_URL, status: 404 }])
  })

  it('logs nothing for the license text and the README answering 404', async () => {
    stubFetch({
      api: () => jsonResponse({ cardData: { license: 'gemma' } }),
      license: () => new Response('not found', { status: 404 }),
      readme: () => new Response('Entry not found', { status: 404 }),
    })

    await expect(fetchModelCard(hfSource)).resolves.toMatchObject({
      licenseKind: 'model-card',
      licenseText: '',
    })
    expect(hfFailures(warn)).toEqual([])
  })

  it('logs card metadata it cannot parse, and rejects as unreachable', async () => {
    stubFetch({ api: () => textResponse('not json') })

    const thrown = await fetchModelCard(hfSource).catch((error: unknown) => error)

    expect(thrown).not.toBeInstanceOf(HfStatusError)
    expect(thrown).toMatchObject({
      message: expect.stringMatching(/^Couldn't reach the model source: /),
    })
    expect(hfFailures(warn)).toEqual([{ url: METADATA_URL, error: expect.any(String) }])
  })

  it.each(['null', '[]', '"a card"'])(
    'logs card metadata reading %s, which is no object, and rejects as unreachable',
    async (body) => {
      const message = 'Hugging Face returned model-card metadata that is not an object'
      stubFetch({ api: () => textResponse(body) })

      const thrown = await fetchModelCard(hfSource).catch((error: unknown) => error)

      expect(thrown).not.toBeInstanceOf(HfStatusError)
      expect(thrown).toMatchObject({ message: `Couldn't reach the model source: ${message}` })
      expect(hfFailures(warn)).toEqual([{ url: METADATA_URL, error: message }])
    },
  )

  it.each([
    ['without cardData', {}],
    ['with a null cardData', { cardData: null }],
  ])('reads card metadata %s as an empty card and logs nothing', async (_what, body) => {
    stubFetch({ api: () => jsonResponse(body), readme: () => textResponse('# Tiny embedder') })

    await expect(fetchModelCard(hfSource)).resolves.toMatchObject({
      licenseKind: 'model-card',
      licenseName: '',
      licenseText: '# Tiny embedder',
    })
    expect(hfFailures(warn)).toEqual([])
  })

  it('rejects a README body that never ends once the timer fires, and logs it', async () => {
    vi.useFakeTimers()
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string, init?: RequestInit) =>
        url.endsWith('/README.md')
          ? new Response(stalledBody('# A card', init?.signal))
          : jsonResponse({ cardData: {} }),
      ),
    )
    let outcome: unknown = 'pending'
    void fetchModelCard(hfSource).then(
      () => {
        outcome = 'resolved'
      },
      (error: unknown) => {
        outcome = error
      },
    )

    await vi.advanceTimersByTimeAsync(HF_REQUEST_TIMEOUT_MS)

    expect(outcome).toMatchObject({ message: "Couldn't reach the model source: aborted" })
    expect(hfFailures(warn)).toEqual([{ url: README_URL, error: 'timed out after 15000 ms' }])
  })

  it('rejects as unreachable, logs each request and leaves no timer when fetch throws synchronously', async () => {
    vi.useFakeTimers()
    vi.stubGlobal(
      'fetch',
      vi.fn(() => {
        throw new TypeError('sync boom')
      }),
    )

    const thrown = await fetchModelCard(hfSource).catch((error: unknown) => error)

    expect(thrown).toMatchObject({ message: "Couldn't reach the model source: sync boom" })
    expect(vi.getTimerCount()).toBe(0)
    expect(hfFailures(warn)).toHaveLength(2)
    expect(hfFailures(warn)).toEqual(
      expect.arrayContaining([
        { url: METADATA_URL, error: 'sync boom' },
        { url: README_URL, error: 'sync boom' },
      ]),
    )
  })
})
