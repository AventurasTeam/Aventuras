import { describe, expect, expectTypeOf, it } from 'vitest'

import {
  PLATFORM_EXECUTION_PROVIDERS as MAIN_PLATFORM_EXECUTION_PROVIDERS,
  type ExecutionProviderName as MainExecutionProviderName,
} from '@/electron/embedder/execution-providers'

import { getDefaultCatalogEntry, type CatalogModelEntry } from './catalog'
import {
  effectiveExecutionProvider,
  executionProvidersFor,
  isExecutionProviderFor,
  PLATFORM_EXECUTION_PROVIDERS,
  resolveExecutionProvider,
  type EmbedderPlatformKey,
  type ExecutionProviderName,
} from './execution-providers'

// The shipped entries default to cpu everywhere, which a skipped catalog tier would still return.
const CURATED: CatalogModelEntry = {
  ...getDefaultCatalogEntry(),
  default_ep: { android: 'nnapi', ios: 'cpu', linux: 'cpu', macos: 'coreml', windows: 'dml' },
}

describe('the execution-provider table', () => {
  // electron/ and lib/ share no imports, so main validates an EP against its own copy.
  it("keeps main's copy identical to lib/embedder's, order included", () => {
    expect(MAIN_PLATFORM_EXECUTION_PROVIDERS).toEqual(PLATFORM_EXECUTION_PROVIDERS)
  })

  // Type-level only: `pnpm typecheck` fails on a drift, the test run doesn't.
  it("keeps main's EP name union identical to lib/embedder's", () => {
    expectTypeOf<MainExecutionProviderName>().toEqualTypeOf<ExecutionProviderName>()
  })

  it('offers no EP for an unknown platform', () => {
    expect(executionProvidersFor(null)).toEqual([])
  })

  it("offers a platform's own EPs, CPU first", () => {
    expect(executionProvidersFor('android')).toEqual(['cpu', 'nnapi'])
    expect(executionProvidersFor('linux')).toEqual(['cpu'])
  })
})

describe('isExecutionProviderFor', () => {
  it.each<[EmbedderPlatformKey | null, string, boolean]>([
    ['macos', 'coreml', true],
    ['windows', 'dml', true],
    ['linux', 'coreml', false],
    ['android', 'cuda', false],
    ['android', 'xnnpack', false],
    [null, 'cpu', false],
  ])('on %s, %s is %s', (key, ep, expected) => {
    expect(isExecutionProviderFor(key, ep)).toBe(expected)
  })
})

describe('effectiveExecutionProvider', () => {
  it("takes runtime.json's EP over the catalog default when the table holds it", () => {
    expect(effectiveExecutionProvider({ ep: 'cpu', source: 'user' }, CURATED, 'android')).toBe(
      'cpu',
    )
  })

  it("takes a curated model's default for the platform when there is no runtime.json", () => {
    expect(effectiveExecutionProvider(undefined, CURATED, 'android')).toBe('nnapi')
    expect(effectiveExecutionProvider(undefined, CURATED, 'macos')).toBe('coreml')
    expect(effectiveExecutionProvider(undefined, CURATED, 'windows')).toBe('dml')
  })

  it('runs CPU for a non-catalog model with no runtime.json', () => {
    expect(effectiveExecutionProvider(undefined, undefined, 'android')).toBe('cpu')
  })

  it('skips an EP the table lacks (a folder from another device) for the catalog default', () => {
    expect(effectiveExecutionProvider({ ep: 'dml', source: 'user' }, CURATED, 'android')).toBe(
      'nnapi',
    )
  })

  it('skips an EP the table lacks for CPU on a non-catalog model', () => {
    expect(effectiveExecutionProvider({ ep: 'coreml', source: 'user' }, undefined, 'android')).toBe(
      'cpu',
    )
  })

  it('skips a catalog default the table lacks', () => {
    const cudaOnLinux: CatalogModelEntry = {
      ...CURATED,
      default_ep: { ...CURATED.default_ep, linux: 'cuda' },
    }
    expect(effectiveExecutionProvider(undefined, cudaOnLinux, 'linux')).toBe('cpu')
  })

  it('runs CPU on an unknown platform, whatever is stored', () => {
    expect(effectiveExecutionProvider({ ep: 'nnapi', source: 'user' }, CURATED, null)).toBe('cpu')
  })
})

describe('resolveExecutionProvider', () => {
  it("names runtime.json's EP and its source when the table holds it", () => {
    expect(resolveExecutionProvider({ ep: 'cpu', source: 'user' }, CURATED, 'android')).toEqual({
      ep: 'cpu',
      source: 'user',
    })
    expect(resolveExecutionProvider({ ep: 'cpu', source: 'catalog' }, CURATED, 'android')).toEqual({
      ep: 'cpu',
      source: 'catalog',
    })
  })

  it("names a curated model's platform default as the catalog's when there is no runtime.json", () => {
    expect(resolveExecutionProvider(undefined, CURATED, 'windows')).toEqual({
      ep: 'dml',
      source: 'catalog',
    })
  })

  it('names CPU as the default for a non-catalog model with no runtime.json', () => {
    expect(resolveExecutionProvider(undefined, undefined, 'macos')).toEqual({
      ep: 'cpu',
      source: 'default',
    })
  })

  it('keeps a user-set CPU apart from the default CPU', () => {
    expect(resolveExecutionProvider({ ep: 'cpu', source: 'user' }, undefined, 'linux')).toEqual({
      ep: 'cpu',
      source: 'user',
    })
  })

  it('reads an EP the table lacks as absent: a curated model runs its catalog default', () => {
    expect(resolveExecutionProvider({ ep: 'dml', source: 'user' }, CURATED, 'android')).toEqual({
      ep: 'nnapi',
      source: 'catalog',
    })
  })

  it('reads an EP the table lacks as absent: a non-catalog model runs the default', () => {
    expect(
      resolveExecutionProvider({ ep: 'coreml', source: 'user' }, undefined, 'android'),
    ).toEqual({ ep: 'cpu', source: 'default' })
  })

  it('skips a catalog default the table lacks for the default', () => {
    const cudaOnLinux: CatalogModelEntry = {
      ...CURATED,
      default_ep: { ...CURATED.default_ep, linux: 'cuda' },
    }
    expect(resolveExecutionProvider(undefined, cudaOnLinux, 'linux')).toEqual({
      ep: 'cpu',
      source: 'default',
    })
  })
})
