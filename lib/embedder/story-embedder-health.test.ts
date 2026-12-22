import { describe, expect, it } from 'vitest'

import type { ProviderInstance } from '@/lib/db'

import {
  corruptInstalledModel,
  installedModel,
  readyInstalledModel,
} from './__tests__/installed-fixtures'
import {
  resolveStoryEmbedderHealth,
  storyEmbedderModelLabel,
  storyEmbedderReasonText,
  type StoryEmbedderBrokenReason,
  type StoryEmbedderHealth,
  type StoryEmbedderSettings,
} from './story-embedder-health'

const MINILM = 'Xenova/all-MiniLM-L6-v2'

const local = (modelId: string): StoryEmbedderSettings => ({
  embeddingBackend: 'local',
  embedding_model_id: modelId,
})

const viaProvider = (
  providerId: string | undefined,
  modelId = 'text-embedding-3-small',
): StoryEmbedderSettings => ({
  embeddingBackend: 'provider',
  embedding_model_id: modelId,
  embedding_provider_id: providerId,
})

type Provider = Pick<ProviderInstance, 'id' | 'type' | 'endpoint'>
const COMPLETE: Provider = {
  id: 'prov-local',
  type: 'openai-compatible',
  endpoint: 'http://localhost:1234/v1',
}
const ANTHROPIC: Provider = { id: 'prov-anthropic', type: 'anthropic' }
const NO_ENDPOINT: Provider = { id: 'prov-bare', type: 'openai-compatible' }
const PROVIDERS = [COMPLETE, ANTHROPIC, NO_ENDPOINT]

describe('resolveStoryEmbedderHealth — local', () => {
  it('waits for the listing when a model id is set', () => {
    expect(resolveStoryEmbedderHealth(local(MINILM), null, [])).toEqual({ kind: 'loading' })
  })

  it.each(['', '   '])('reads a blank model id %j as no-model without the listing', (id) => {
    expect(resolveStoryEmbedderHealth(local(id), null, [])).toEqual({
      kind: 'broken',
      reason: 'no-model',
    })
  })

  it('is healthy on a ready install', () => {
    expect(resolveStoryEmbedderHealth(local(MINILM), [readyInstalledModel(MINILM)], [])).toEqual({
      kind: 'healthy',
    })
  })

  it('reads an id absent from the listing as model-not-installed', () => {
    expect(
      resolveStoryEmbedderHealth(local(MINILM), [readyInstalledModel('acme/other-embed')], []),
    ).toEqual({ kind: 'broken', reason: 'model-not-installed' })
  })

  it('names the files an install lacks', () => {
    const lacking = installedModel(MINILM, { missingFiles: ['tokenizer.json'] })
    expect(resolveStoryEmbedderHealth(local(MINILM), [lacking], [])).toEqual({
      kind: 'broken',
      reason: 'model-files-missing',
      missingFiles: ['tokenizer.json'],
      corruptMeta: false,
    })
  })

  it('matches a damaged install by its folder name', () => {
    expect(
      resolveStoryEmbedderHealth(
        local(MINILM),
        [corruptInstalledModel('xenova--all-minilm-l6-v2')],
        [],
      ),
    ).toEqual({
      kind: 'broken',
      reason: 'model-files-missing',
      missingFiles: [],
      corruptMeta: true,
    })
  })

  it('reads a catalog install with no integration row as missing-local-integration', () => {
    const unlisted = readyInstalledModel('acme/unlisted-catalog', { source: 'catalog' })
    expect(resolveStoryEmbedderHealth(local('acme/unlisted-catalog'), [unlisted], [])).toEqual({
      kind: 'broken',
      reason: 'missing-local-integration',
    })
  })
})

describe('resolveStoryEmbedderHealth — provider (never loading: every case passes a null listing)', () => {
  it.each([undefined, '', '  '])('reads provider id %j as no-provider', (providerId) => {
    expect(resolveStoryEmbedderHealth(viaProvider(providerId), null, PROVIDERS)).toEqual({
      kind: 'broken',
      reason: 'no-provider',
    })
  })

  it('reads a blank model id as no-model', () => {
    expect(resolveStoryEmbedderHealth(viaProvider('prov-local', ''), null, PROVIDERS)).toEqual({
      kind: 'broken',
      reason: 'no-model',
    })
  })

  it('reads an id absent from the providers as provider-missing', () => {
    expect(resolveStoryEmbedderHealth(viaProvider('prov-deleted'), null, PROVIDERS)).toEqual({
      kind: 'broken',
      reason: 'provider-missing',
    })
  })

  it('reads an Anthropic provider as provider-cannot-embed', () => {
    expect(resolveStoryEmbedderHealth(viaProvider('prov-anthropic'), null, PROVIDERS)).toEqual({
      kind: 'broken',
      reason: 'provider-cannot-embed',
    })
  })

  it('reads an OpenAI-compatible provider without an endpoint as provider-missing-endpoint', () => {
    expect(resolveStoryEmbedderHealth(viaProvider('prov-bare'), null, PROVIDERS)).toEqual({
      kind: 'broken',
      reason: 'provider-missing-endpoint',
    })
  })

  it('is healthy on a complete OpenAI-compatible provider', () => {
    expect(resolveStoryEmbedderHealth(viaProvider('prov-local'), null, PROVIDERS)).toEqual({
      kind: 'healthy',
    })
  })
})

describe('storyEmbedderReasonText', () => {
  const NO_FLAGS = { switchPending: false, listingFailed: false }

  it.each([
    ['no-model', 'No embedding model is configured for this story.'],
    ['no-provider', "The embedding provider isn't configured."],
    ['model-not-installed', "The current embedding model isn't installed on this device."],
    [
      'missing-local-integration',
      'This version of the app has no settings for the current embedding model.',
    ],
    ['provider-missing', 'The embedding provider was removed.'],
    [
      'provider-cannot-embed',
      "The embedding provider can't embed. Only OpenAI-compatible providers can.",
    ],
    ['provider-missing-endpoint', 'The embedding provider has no endpoint URL.'],
  ] satisfies [StoryEmbedderBrokenReason, string][])('gives %s its own line', (reason, line) => {
    expect(storyEmbedderReasonText({ kind: 'broken', reason }, NO_FLAGS)).toBe(line)
  })

  it('names the files an install lacks', () => {
    expect(
      storyEmbedderReasonText(
        {
          kind: 'broken',
          reason: 'model-files-missing',
          missingFiles: ['tokenizer.json', 'config.json'],
          corruptMeta: false,
        },
        NO_FLAGS,
      ),
    ).toBe('The current embedding model is missing files: tokenizer.json, config.json.')
  })

  it('reads an unusable manifest as a damaged install', () => {
    expect(
      storyEmbedderReasonText(
        { kind: 'broken', reason: 'model-files-missing', missingFiles: [], corruptMeta: true },
        NO_FLAGS,
      ),
    ).toBe("The current embedding model's install is damaged.")
  })

  it('gives a healthy story the next-turn line', () => {
    expect(storyEmbedderReasonText({ kind: 'healthy' }, NO_FLAGS)).toBe(
      "They embed before their branch's next turn.",
    )
  })

  it('gives a healthy story with a switch pending the switch line', () => {
    expect(
      storyEmbedderReasonText({ kind: 'healthy' }, { switchPending: true, listingFailed: false }),
    ).toBe('They embed once the switch finishes or is cancelled.')
  })

  it.each([false, true])('gives loading no line (switch pending: %s)', (switchPending) => {
    expect(
      storyEmbedderReasonText({ kind: 'loading' }, { switchPending, listingFailed: false }),
    ).toBeNull()
  })

  it.each([false, true])(
    "says a failed listing couldn't check the install while loading (switch pending: %s)",
    (switchPending) => {
      expect(
        storyEmbedderReasonText({ kind: 'loading' }, { switchPending, listingFailed: true }),
      ).toBe("Couldn't check whether this embedding model is installed.")
    },
  )

  it("keeps a judged health's own line when the listing failed", () => {
    expect(
      storyEmbedderReasonText({ kind: 'healthy' }, { switchPending: false, listingFailed: true }),
    ).toBe("They embed before their branch's next turn.")
    expect(
      storyEmbedderReasonText(
        { kind: 'broken', reason: 'provider-missing' },
        { switchPending: false, listingFailed: true },
      ),
    ).toBe('The embedding provider was removed.')
  })
})

describe('storyEmbedderModelLabel', () => {
  it('gives a local catalog model its display name', () => {
    expect(storyEmbedderModelLabel(local(MINILM))).toBe('MiniLM-L6 (lightweight)')
  })

  it('gives a non-catalog local id raw', () => {
    expect(storyEmbedderModelLabel(local('acme/tiny-embed'))).toBe('acme/tiny-embed')
  })

  it("gives a provider's copy of a catalog id raw", () => {
    expect(storyEmbedderModelLabel(viaProvider('prov-local', MINILM))).toBe(
      'Xenova/all-MiniLM-L6-v2',
    )
  })

  it.each(['', '   '])('gives a blank id %j no label', (id) => {
    expect(storyEmbedderModelLabel(local(id))).toBeNull()
  })
})

describe('the files-missing arm keeps the install failure link', () => {
  it('pairs a readable manifest with named files and a damaged one with none (checked by tsc)', () => {
    const unrepresentable = [
      // @ts-expect-error files missing, with none named
      { kind: 'broken', reason: 'model-files-missing', corruptMeta: false, missingFiles: [] },
      // @ts-expect-error a damaged manifest names no files
      { kind: 'broken', reason: 'model-files-missing', corruptMeta: true, missingFiles: ['a'] },
    ] satisfies StoryEmbedderHealth[]

    expect(unrepresentable).toHaveLength(2)
  })
})
