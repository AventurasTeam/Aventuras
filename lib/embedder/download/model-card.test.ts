import { afterEach, describe, expect, it, vi } from 'vitest'

import type { CatalogEntry } from '@/components/compounds/embedder-download-dialog-machine'

import { HfStatusError } from './failure'
import { fetchModelCard } from './model-card'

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
    ['card metadata', 'api', 429],
    ['card metadata', 'api', 403],
    ['README', 'readme', 451],
    ['license text', 'license', 429],
  ] as const)(
    'rejects a %s fetch answered %i with its status attached',
    async (_what, target, status) => {
      stubFetch({ [target]: () => new Response('no', { status }) })

      const thrown = await fetchModelCard(hfSource).catch((error: unknown) => error)

      expect(thrown).toBeInstanceOf(HfStatusError)
      expect(thrown).toMatchObject({ status, message: expect.stringContaining(String(status)) })
    },
  )
})
