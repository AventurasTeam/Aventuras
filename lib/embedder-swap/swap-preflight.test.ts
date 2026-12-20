import { afterEach, describe, expect, it, vi } from 'vitest'

import {
  APP_SETTINGS_DEFAULTS,
  APP_SETTINGS_SINGLETON_ID,
  appSettings,
  buildStorySettings,
  type DbCtx,
  type ProviderInstance,
  type StorySettings,
} from '@/lib/db'
import { createTestDb } from '@/lib/db/__tests__/test-db'
import type { InstalledModelInfo } from '@/lib/embedder'
import {
  appSettingsStore,
  currentStoryStore,
  embedderSwapStore,
  rehydrateAppSettings,
  rehydrateStories,
  storiesStore,
} from '@/lib/stores'

import { cancelStorySwap } from './app-deps'
import { checkSwapTarget } from './swap-preflight'

const MINILM = 'Xenova/all-MiniLM-L6-v2'
const CUSTOM = 'acme/custom-embedder'
const TARGET_MODEL = 'text-embedding-3-large'
const CORE_FILES = ['model.onnx', 'config.json', 'tokenizer.json', 'tokenizer_config.json']
const MARKER_KEYS = [
  'embedding_swap_target',
  'embedding_swap_backend',
  'embedding_swap_provider_id',
  'embedding_swap_source_dim',
  'embedding_swap_target_dim',
]

function settingsOn(backend: 'local' | 'provider', modelId: string): StorySettings {
  return buildStorySettings('adventure', {
    defaultStorySettings: { embeddingBackend: backend },
    embeddingModelId: modelId,
    embeddingProviderId: backend === 'provider' ? 'prov1' : null,
    defaultSuggestionCategories: APP_SETTINGS_DEFAULTS.defaultSuggestionCategories,
  })
}

const ON_MINILM = settingsOn('local', MINILM)

const LOCAL_MARKER: StorySettings = {
  ...ON_MINILM,
  embedding_swap_target: CUSTOM,
  embedding_swap_source_dim: 384,
  embedding_swap_target_dim: 1024,
}

const PROVIDER_MARKER: StorySettings = {
  ...ON_MINILM,
  embedding_swap_target: TARGET_MODEL,
  embedding_swap_backend: 'provider',
  embedding_swap_provider_id: 'prov1',
  embedding_swap_source_dim: 384,
  embedding_swap_target_dim: 1536,
}

const READY_CUSTOM: InstalledModelInfo = {
  id: CUSTOM,
  dirName: 'acme--custom-embedder',
  sizeBytes: 1_000_000,
  corruptMeta: false,
  source: 'custom-import',
  installedAt: 1_700_000_000_000,
  dim: 1024,
  files: CORE_FILES,
  missingFiles: [],
}

const CORRUPT_CUSTOM: InstalledModelInfo = {
  id: CUSTOM,
  dirName: 'acme--custom-embedder',
  sizeBytes: 1_000_000,
  corruptMeta: true,
  source: null,
  installedAt: null,
  dim: null,
  files: [],
  missingFiles: [],
}

function listing(models: InstalledModelInfo[]) {
  return vi.fn(async (): Promise<InstalledModelInfo[]> => models)
}

function provider(over: Partial<ProviderInstance> = {}): ProviderInstance {
  return {
    id: 'prov1',
    type: 'openai-compatible',
    displayName: 'Local llama.cpp',
    apiKey: 'k',
    endpoint: 'http://localhost:1234/v1',
    favoriteModelIds: [],
    ...over,
  }
}

async function seed(
  settings: StorySettings,
  providers: ProviderInstance[],
): Promise<{ ctx: DbCtx; sqlite: Awaited<ReturnType<typeof createTestDb>>['sqlite'] }> {
  const { db, sqlite, runInTransaction } = await createTestDb()
  await db.insert(appSettings).values({
    id: APP_SETTINGS_SINGLETON_ID,
    ...APP_SETTINGS_DEFAULTS,
    providers,
  })
  await rehydrateAppSettings(db)
  sqlite
    .prepare('INSERT INTO stories (id, title, settings, created_at, updated_at) VALUES (?,?,?,?,?)')
    .run('s1', 'S', JSON.stringify(settings), 1000, 1000)
  await rehydrateStories(db)
  return { ctx: { db, runInTransaction }, sqlite }
}

afterEach(() => {
  vi.restoreAllMocks()
  appSettingsStore.__reset()
  storiesStore.__reset()
  currentStoryStore.__reset()
  embedderSwapStore.__reset()
})

describe('checkSwapTarget', () => {
  it('passes a story with no marker without reading anything', async () => {
    const list = listing([])

    await expect(checkSwapTarget(ON_MINILM, list)).resolves.toEqual({ status: 'resolvable' })
    expect(list).not.toHaveBeenCalled()
  })

  it('reads a local target that is not installed as unresolvable', async () => {
    await expect(checkSwapTarget(LOCAL_MARKER, listing([]))).resolves.toEqual({
      status: 'unresolvable',
      reason: 'model-not-installed',
    })
  })

  it('names the files a damaged local target is missing', async () => {
    const damaged: InstalledModelInfo = { ...READY_CUSTOM, missingFiles: ['tokenizer.json'] }

    await expect(checkSwapTarget(LOCAL_MARKER, listing([damaged]))).resolves.toEqual({
      status: 'unresolvable',
      reason: 'model-files-missing',
      missingFiles: ['tokenizer.json'],
      corruptMeta: false,
    })
  })

  it('reads a local target whose manifest is corrupt as a damaged install', async () => {
    await expect(checkSwapTarget(LOCAL_MARKER, listing([CORRUPT_CUSTOM]))).resolves.toEqual({
      status: 'unresolvable',
      reason: 'model-files-missing',
      missingFiles: [],
      corruptMeta: true,
    })
  })

  it('passes a ready local target', async () => {
    await expect(checkSwapTarget(LOCAL_MARKER, listing([READY_CUSTOM]))).resolves.toEqual({
      status: 'resolvable',
    })
  })

  it('checks a local target against the listing when the story itself is on a provider', async () => {
    const crossBackend: StorySettings = {
      ...settingsOn('provider', 'text-embedding-3-small'),
      embedding_swap_target: CUSTOM,
      embedding_swap_backend: 'local',
    }

    await expect(checkSwapTarget(crossBackend, listing([READY_CUSTOM]))).resolves.toEqual({
      status: 'resolvable',
    })
    await expect(checkSwapTarget(crossBackend, listing([]))).resolves.toEqual({
      status: 'unresolvable',
      reason: 'model-not-installed',
    })
  })

  it('reads a removed provider as no-provider, and Cancel switch still clears every marker key', async () => {
    const { ctx, sqlite } = await seed(PROVIDER_MARKER, [])

    await expect(checkSwapTarget(PROVIDER_MARKER)).resolves.toEqual({
      status: 'unresolvable',
      reason: 'no-provider',
    })

    // Guards the stored end state only: the resolver reads a gone provider as ok, so this
    // passes even if cancel resolved the target; app-deps.test.ts holds that ordering.
    await expect(cancelStorySwap('s1', ctx)).resolves.toBe('cancelled')
    const row = sqlite.prepare('SELECT settings FROM stories WHERE id = ?').get('s1') as {
      settings: string
    }
    const stored = JSON.parse(row.settings) as Record<string, unknown>
    for (const key of MARKER_KEYS) expect(stored).not.toHaveProperty(key)
    expect(stored.embedding_model_id).toBe(MINILM)
  })

  it('reads a provider whose type cannot embed as unresolvable', async () => {
    await seed(PROVIDER_MARKER, [provider({ type: 'anthropic' })])

    await expect(checkSwapTarget(PROVIDER_MARKER)).resolves.toEqual({
      status: 'unresolvable',
      reason: 'provider-cannot-embed',
    })
  })

  it('reads a provider with a blank endpoint as unresolvable', async () => {
    await seed(PROVIDER_MARKER, [provider({ endpoint: '   ' })])

    await expect(checkSwapTarget(PROVIDER_MARKER)).resolves.toEqual({
      status: 'unresolvable',
      reason: 'provider-missing-endpoint',
    })
  })

  it('passes a usable provider without reading the installed models', async () => {
    await seed(PROVIDER_MARKER, [provider()])
    const list = listing([])

    await expect(checkSwapTarget(PROVIDER_MARKER, list)).resolves.toEqual({ status: 'resolvable' })
    expect(list).not.toHaveBeenCalled()
  })

  it('reads a provider marker that names no provider as no-provider', async () => {
    const { embedding_swap_provider_id: _providerId, ...unnamed } = PROVIDER_MARKER
    await seed(unnamed, [provider()])

    await expect(checkSwapTarget(unnamed)).resolves.toEqual({
      status: 'unresolvable',
      reason: 'no-provider',
    })
  })

  it("checks the story's own provider when the marker records no backend", async () => {
    const sameBackend: StorySettings = {
      ...settingsOn('provider', 'text-embedding-3-small'),
      embedding_swap_target: TARGET_MODEL,
    }
    await seed(sameBackend, [provider({ type: 'anthropic' })])

    await expect(checkSwapTarget(sameBackend)).resolves.toEqual({
      status: 'unresolvable',
      reason: 'provider-cannot-embed',
    })
  })

  it('rejects when the installed-model listing does, giving no verdict', async () => {
    await expect(
      checkSwapTarget(LOCAL_MARKER, async () => {
        throw new Error('IPC channel closed')
      }),
    ).rejects.toThrow('IPC channel closed')
  })
})
