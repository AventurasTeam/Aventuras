import { describe, expect, it } from 'vitest'

import type { StoryEmbedderHealth } from '@/lib/embedder'

import { resolveEmbedderActionStates, resolveEmbedderBanner } from './embedder-status'

const HEALTHY: StoryEmbedderHealth = { kind: 'healthy' }
const LOADING: StoryEmbedderHealth = { kind: 'loading' }
const NOT_INSTALLED: StoryEmbedderHealth = { kind: 'broken', reason: 'model-not-installed' }
const PROVIDER_GONE: StoryEmbedderHealth = { kind: 'broken', reason: 'provider-missing' }
const NO_MODEL: StoryEmbedderHealth = { kind: 'broken', reason: 'no-model' }
const FILES_MISSING: StoryEmbedderHealth = {
  kind: 'broken',
  reason: 'model-files-missing',
  missingFiles: ['tokenizer.json'],
  corruptMeta: false,
}

const GENERATING = 'Wait for the current turn to finish.'

const banner = (overrides: Partial<Parameters<typeof resolveEmbedderBanner>[0]>) =>
  resolveEmbedderBanner({
    staleTotal: 0,
    health: HEALTHY,
    modelLabel: 'MiniLM-L6 (lightweight)',
    swapMarkerStored: false,
    reindexRunning: false,
    listingFailed: false,
    ...overrides,
  })

const states = (overrides: Partial<Parameters<typeof resolveEmbedderActionStates>[0]>) =>
  resolveEmbedderActionStates({
    generationBlocked: false,
    generationReason: undefined,
    reindexRunning: false,
    swapMarkerStored: false,
    health: HEALTHY,
    listingFailed: false,
    ...overrides,
  })

const ENABLED = { disabled: false, disabledReason: undefined }
const disabledWith = (disabledReason: string | undefined) => ({ disabled: true, disabledReason })

describe('resolveEmbedderBanner', () => {
  describe('hidden', () => {
    it('on a healthy embedder at zero stale rows', () => {
      expect(banner({})).toBeNull()
    })

    it('while the listing loads at zero stale rows', () => {
      expect(banner({ health: LOADING })).toBeNull()
    })

    it('when the listing failed at zero stale rows', () => {
      expect(banner({ health: LOADING, listingFailed: true })).toBeNull()
    })
  })

  it('names the pending rows and the model, with the next-turn line', () => {
    expect(banner({ staleTotal: 12 })).toEqual({
      headline: '12 rows pending re-embed under MiniLM-L6 (lightweight).',
      reason: "They embed before their branch's next turn.",
    })
  })

  it('uses the singular for one row', () => {
    expect(banner({ staleTotal: 1 })?.headline).toBe(
      '1 row pending re-embed under MiniLM-L6 (lightweight).',
    )
  })

  it('gives the switch line while a switch marker is stored', () => {
    expect(banner({ staleTotal: 4, swapMarkerStored: true })).toEqual({
      headline: '4 rows pending re-embed under MiniLM-L6 (lightweight).',
      reason: 'They embed once the switch finishes or is cancelled.',
    })
  })

  it('gives the switch line while a re-index runs before its marker reaches the stores', () => {
    expect(banner({ staleTotal: 4, reindexRunning: true, swapMarkerStored: false })).toEqual({
      headline: '4 rows pending re-embed under MiniLM-L6 (lightweight).',
      reason: 'They embed once the switch finishes or is cancelled.',
    })
  })

  it('shows the headline with no reason while the listing loads', () => {
    expect(banner({ staleTotal: 12, health: LOADING })).toEqual({
      headline: '12 rows pending re-embed under MiniLM-L6 (lightweight).',
      reason: null,
    })
  })

  it('says the listing failed, never that the model is missing', () => {
    expect(banner({ staleTotal: 12, health: LOADING, listingFailed: true })).toEqual({
      headline: '12 rows pending re-embed under MiniLM-L6 (lightweight).',
      reason: "Couldn't check whether this embedding model is installed.",
    })
  })

  it('names the files a broken install lacks', () => {
    expect(banner({ staleTotal: 3, health: FILES_MISSING })).toEqual({
      headline: '3 rows pending re-embed under MiniLM-L6 (lightweight).',
      reason: 'The current embedding model is missing files: tokenizer.json.',
    })
  })

  it('reads a broken embedder at zero stale rows as unavailable, with its reason', () => {
    expect(banner({ health: PROVIDER_GONE })).toEqual({
      headline: 'Current embedder unavailable.',
      reason: 'The embedding provider was removed.',
    })
  })

  it('drops the model from the headline when the label is null', () => {
    expect(banner({ staleTotal: 12, health: NO_MODEL, modelLabel: null })).toEqual({
      headline: '12 rows pending re-embed.',
      reason: 'No embedding model is configured for this story.',
    })
    expect(banner({ staleTotal: 1, health: NO_MODEL, modelLabel: null })?.headline).toBe(
      '1 row pending re-embed.',
    )
  })

  it('ignores a failed listing once the health is judged (a provider story)', () => {
    expect(banner({ staleTotal: 12, health: HEALTHY, listingFailed: true })).toEqual({
      headline: '12 rows pending re-embed under MiniLM-L6 (lightweight).',
      reason: "They embed before their branch's next turn.",
    })
  })
})

describe('resolveEmbedderActionStates', () => {
  it('enables both on a healthy embedder', () => {
    expect(states({})).toEqual({ switchEmbedder: ENABLED, reindexNow: ENABLED })
  })

  it("disables both during generation, with the route's reason", () => {
    expect(states({ generationBlocked: true, generationReason: GENERATING })).toEqual({
      switchEmbedder: disabledWith(GENERATING),
      reindexNow: disabledWith(GENERATING),
    })
  })

  it('keeps the generation block when the route gives no reason', () => {
    expect(states({ generationBlocked: true })).toEqual({
      switchEmbedder: disabledWith(undefined),
      reindexNow: disabledWith(undefined),
    })
  })

  it('disables both while a re-index runs', () => {
    const busy = disabledWith('An embedder operation is already running for this story.')
    expect(states({ reindexRunning: true })).toEqual({ switchEmbedder: busy, reindexNow: busy })
  })

  it('disables both while a switch marker is stored', () => {
    const pending = disabledWith('A switch is already pending for this story.')
    expect(states({ swapMarkerStored: true })).toEqual({
      switchEmbedder: pending,
      reindexNow: pending,
    })
  })

  it('keeps Switch embedder enabled on a broken embedder and steers re-index to it', () => {
    expect(states({ health: NOT_INSTALLED })).toEqual({
      switchEmbedder: ENABLED,
      reindexNow: disabledWith('Current embedder unavailable — use Switch embedder.'),
    })
  })

  it('disables re-index while the embedder is checked', () => {
    expect(states({ health: LOADING })).toEqual({
      switchEmbedder: ENABLED,
      reindexNow: disabledWith('Checking the current embedder…'),
    })
  })

  it('disables re-index with the listing-failed reason', () => {
    expect(states({ health: LOADING, listingFailed: true })).toEqual({
      switchEmbedder: ENABLED,
      reindexNow: disabledWith(
        "Couldn't check the installed models. Leave this tab and come back to retry.",
      ),
    })
  })

  it('enables re-index on a healthy provider story whatever the listing did', () => {
    expect(states({ health: HEALTHY, listingFailed: true })).toEqual({
      switchEmbedder: ENABLED,
      reindexNow: ENABLED,
    })
  })

  describe('the first reason wins', () => {
    it('generation over a stored marker', () => {
      expect(
        states({ generationBlocked: true, generationReason: GENERATING, swapMarkerStored: true }),
      ).toEqual({
        switchEmbedder: disabledWith(GENERATING),
        reindexNow: disabledWith(GENERATING),
      })
    })

    it('generation over a running re-index', () => {
      expect(
        states({ generationBlocked: true, generationReason: GENERATING, reindexRunning: true }),
      ).toEqual({
        switchEmbedder: disabledWith(GENERATING),
        reindexNow: disabledWith(GENERATING),
      })
    })

    it('a running re-index over a stored marker', () => {
      const busy = disabledWith('An embedder operation is already running for this story.')
      expect(states({ reindexRunning: true, swapMarkerStored: true })).toEqual({
        switchEmbedder: busy,
        reindexNow: busy,
      })
    })

    it('a stored marker over a broken embedder', () => {
      expect(states({ swapMarkerStored: true, health: NOT_INSTALLED }).reindexNow).toEqual(
        disabledWith('A switch is already pending for this story.'),
      )
    })

    it('a broken embedder over a failed listing', () => {
      expect(states({ health: NO_MODEL, listingFailed: true }).reindexNow).toEqual(
        disabledWith('Current embedder unavailable — use Switch embedder.'),
      )
    })
  })
})
