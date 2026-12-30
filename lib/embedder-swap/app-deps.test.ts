import { eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest'

import { deleteStory } from '@/lib/actions'
import { embedViaProvider } from '@/lib/ai'
import {
  APP_SETTINGS_DEFAULTS,
  APP_SETTINGS_SINGLETON_ID,
  appSettings,
  branches,
  buildStorySettings,
  clearSwapTargetOp,
  compositeText,
  ensureVecTables,
  execRaw,
  packFloat32,
  setSwapTargetOp,
  sourceHash,
  stories,
  storyDefinitionSchema,
  VEC_FAMILIES,
  type DbCtx,
  type EmbeddedFieldRow,
  type EmbeddingTarget,
  type ProviderInstance,
  type SqlOp,
  type StorySettings,
} from '@/lib/db'
import { createTestDb } from '@/lib/db/__tests__/test-db'
import { plantVec } from '@/lib/db/__tests__/vec-fixtures'
import { logger } from '@/lib/diagnostics'
import {
  createDrainController,
  embedRowsToVecOps,
  embedTexts,
  listInstalledLocal,
  tryMarkLocalModelForRemoval,
  __resetRemovalMarksForTest,
  type DrainDeps,
  type EmbedderConfig,
} from '@/lib/embedder'
import { corruptInstalledModel, installedModel } from '@/lib/embedder/__tests__/installed-fixtures'
import {
  currentStoryStore,
  embedderSwapStore,
  embeddingStatusStore,
  generationStore,
  rehydrateAppSettings,
  rehydrateStories,
  storiesStore,
  type RunState,
} from '@/lib/stores'

import {
  buildDrainController,
  cancelStorySwap,
  composeRetrievalEmbedDeps,
  drainRunningStoryIds,
  embedClassifierDescriptions,
  isStorySwapPending,
  setDrainRunningProbe,
  setDrainStatusSink,
  makeCallbackGuards,
  readStorySwapPending,
  forgetEmbeddingStatus,
  refreshEmbeddingStatus,
  reindexStoryNow,
  RelabelBlockedError,
  relabelStory,
  resolveDrainConfig,
  resolveStorySwapConfig,
  resolveStorySwapConfigLive,
  resumeStorySwap,
  runExclusive,
  startStorySwap,
  storyIdsWithAdmittedLocalTarget,
  storyVectorDims,
  SwapBusyError,
  SwapConfigError,
  swapMarkerStored,
  withTurnAdmission,
} from './app-deps'
import {
  cancelSwap,
  reindexStory,
  relabelModel,
  resumeSwap,
  startSwap,
  SwapNotInProgressError,
  SwapStoryMissingError,
  type SwapParams,
} from './engine'

// Wrapped, not replaced: every other test here relies on the real embed surface,
// so the spies default to the genuine implementations and only the retrieval-dep
// tests below override them.
vi.mock('@/lib/embedder', async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>()
  return {
    ...actual,
    embedTexts: vi.fn(actual.embedTexts as typeof embedTexts),
    embedRowsToVecOps: vi.fn(actual.embedRowsToVecOps as typeof embedRowsToVecOps),
    createDrainController: vi.fn(actual.createDrainController as typeof createDrainController),
  }
})

// Wrapped, not replaced, like the embedder spies above: one test reads what reaches the provider
// call, and every other test keeps the real one. Mocked at the defining module so the barrel and
// the embedder's lazy `import('@/lib/ai')` both resolve the wrapped function.
vi.mock('@/lib/ai/embedding', async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>()
  return {
    ...actual,
    embedViaProvider: vi.fn(actual.embedViaProvider as typeof embedViaProvider),
  }
})

vi.mock('./engine', async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>()
  return {
    ...actual,
    startSwap: vi.fn(),
    resumeSwap: vi.fn(),
    reindexStory: vi.fn(),
    // Defaults to the real unwind so marker-clearing assertions keep working;
    // tests that only need the resolved call args override it for one call.
    cancelSwap: vi.fn(actual.cancelSwap as typeof cancelSwap),
    relabelModel: vi.fn(actual.relabelModel as typeof relabelModel),
  }
})

// The swap paths resolve their target live; no bridge exists here to list through.
vi.mock('@/lib/embedder/local/runtime', async (importOriginal) => {
  const { installedModel } = await import('@/lib/embedder/__tests__/installed-fixtures')
  return {
    ...(await importOriginal<Record<string, unknown>>()),
    listInstalledLocal: vi.fn(async () => [
      installedModel('Xenova/all-MiniLM-L6-v2'),
      installedModel('onnx-community/embeddinggemma-300m-ONNX'),
    ]),
  }
})

const MINILM = 'Xenova/all-MiniLM-L6-v2'
const GEMMA = 'onnx-community/embeddinggemma-300m-ONNX'

function startHardGate(): void {
  generationStore.startRun({
    runId: 'run-hard-gate',
    kind: 'per-turn',
    gateBehavior: 'hard-gate',
    interruptible: null,
    beforeTurn: false,
    actionId: 'action-hard-gate',
    storyId: 's1',
    branchId: 'b1',
    abortController: new AbortController(),
    currentPhase: 'narrative',
    intermediates: {},
    terminal: Promise.resolve(),
    resolveTerminal: () => {},
  } satisfies RunState)
}

// These tests only ever vary the embedder trio, so the mode and the suggestion
// palette buildStorySettings also seeds are pinned to their app defaults here
// rather than restated at ~24 call sites.
function storySettings(
  defaultStorySettings: Partial<StorySettings>,
  embeddingModelId: string | null,
  embeddingProviderId: string | null,
  effectiveDim?: number,
): StorySettings {
  return buildStorySettings(
    'adventure',
    {
      defaultStorySettings,
      embeddingModelId,
      embeddingProviderId,
      defaultSuggestionCategories: APP_SETTINGS_DEFAULTS.defaultSuggestionCategories,
    },
    effectiveDim,
  )
}

// resetAllMocks BEFORE restoreAllMocks: restoreAllMocks only undoes vi.spyOn spies,
// so only reset restores the vi.fn(actual.x) factories below — without it one test's
// mockImplementation leaks into every later describe.
afterEach(() => {
  vi.resetAllMocks()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  setDrainStatusSink(null)
  setDrainRunningProbe(null)
  __resetRemovalMarksForTest()
  generationStore.__reset()
  storiesStore.__reset()
  currentStoryStore.__reset()
  embedderSwapStore.__reset()
})

describe('runExclusive single-flight lock', () => {
  it('rejects a concurrent second call for the same story with SwapBusyError', async () => {
    let release: () => void = () => {}
    const gate = new Promise<void>((resolve) => {
      release = resolve
    })

    const first = runExclusive('s1', () => gate.then(() => 'first' as const))
    await expect(runExclusive('s1', async () => 'second')).rejects.toBeInstanceOf(SwapBusyError)

    release()
    await expect(first).resolves.toBe('first')
    // Lock released on settle: a fresh call for the same story now succeeds.
    await expect(runExclusive('s1', async () => 'again')).resolves.toBe('again')
  })

  it('allows concurrent calls for different stories', async () => {
    let releaseA: () => void = () => {}
    const gateA = new Promise<void>((resolve) => {
      releaseA = resolve
    })

    const a = runExclusive('sA', () => gateA.then(() => 'A' as const))
    await expect(runExclusive('sB', async () => 'B')).resolves.toBe('B')

    releaseA()
    await expect(a).resolves.toBe('A')
  })

  it('releases the lock when the wrapped fn rejects', async () => {
    await expect(
      runExclusive('s1', async () => {
        throw new Error('boom')
      }),
    ).rejects.toThrow('boom')
    await expect(runExclusive('s1', async () => 'ok')).resolves.toBe('ok')
  })
})

describe('callback guards', () => {
  it('a throwing onProgress never propagates out of the guard', () => {
    vi.spyOn(embedderSwapStore, 'setProgress').mockImplementation(() => {
      throw new Error('ui blew up')
    })
    const guards = makeCallbackGuards('s1')
    expect(() => guards.onProgress(1, 4)).not.toThrow()
  })

  it('isCancelRequested reflects the flag on the running swap', () => {
    const guards = makeCallbackGuards('s1')
    expect(guards.isCancelRequested()).toBe(false)
    // A cancel only exists against a live run, so the guard reads false until
    // one is open — there is no slot for a flag to sit in beforehand.
    embedderSwapStore.requestCancel('s1')
    expect(guards.isCancelRequested()).toBe(false)

    embedderSwapStore.beginProgress('s1', 'reindex')
    embedderSwapStore.requestCancel('s1')
    expect(guards.isCancelRequested()).toBe(true)
  })

  it('isCancelRequested defaults to false when the store read throws', () => {
    vi.spyOn(embedderSwapStore, 'getState').mockImplementation(() => {
      throw new Error('store gone')
    })
    expect(makeCallbackGuards('s1').isCancelRequested()).toBe(false)
  })
})

describe('stale cancel-flag isolation across operations', () => {
  async function seedStory(): Promise<DbCtx> {
    const { db, sqlite, runInTransaction } = await createTestDb()
    const settings = storySettings({}, MINILM, null)
    sqlite
      .prepare(
        'INSERT INTO stories (id, title, settings, created_at, updated_at) VALUES (?,?,?,?,?)',
      )
      .run('s1', 'S', JSON.stringify(settings), 1000, 1000)
    sqlite
      .prepare('INSERT INTO branches (id, story_id, name, created_at) VALUES (?,?,?,?)')
      .run('b1', 's1', 'main', 1000)
    await rehydrateStories(db)
    return { db, runInTransaction }
  }

  it('a cancel with nothing running does not poison the next swap', async () => {
    const ctx = await seedStory()

    // A cancel against a story with no in-flight swap must not leave a flag the
    // next swap's first batch poll would read.
    await cancelStorySwap('s1', ctx)
    expect(embedderSwapStore.isCancelRequested('s1')).toBe(false)

    let firstPoll: boolean | undefined
    vi.mocked(startSwap).mockImplementation(async (deps) => {
      firstPoll = deps.isCancelRequested()
      return 'completed'
    })

    const result = await startStorySwap('s1', { modelId: MINILM, backend: 'local' }, ctx)

    expect(startSwap).toHaveBeenCalledOnce()
    expect(firstPoll).toBe(false)
    expect(result).toBe('completed')
  })

  it('opens a staging run as a re-index, counting from nothing', async () => {
    const ctx = await seedStory()
    let during: unknown = 'never ran'
    vi.mocked(startSwap).mockImplementation(async () => {
      during = embedderSwapStore.progressFor(embedderSwapStore.getState(), 's1')
      return 'completed'
    })

    await startStorySwap('s1', { modelId: MINILM, backend: 'local' }, ctx)

    expect(during).toEqual({
      storyId: 's1',
      kind: 'reindex',
      done: 0,
      total: 0,
      cancelRequested: false,
    })
  })
})

const PROVIDER_MODEL = 'text-embedding-3-small'
const TARGET_MODEL = 'text-embedding-3-large'

function cachedProvider(
  id: string,
  models: {
    id: string
    capabilities?: { matryoshkaSupported?: boolean; embeddingDim?: number }
  }[],
): ProviderInstance {
  return {
    id,
    type: 'openai-compatible',
    displayName: id,
    apiKey: 'k',
    endpoint: 'http://localhost:1234/v1',
    favoriteModelIds: [],
    cachedModels: models,
  }
}

async function seedStores(
  settings: StorySettings,
  providers: ProviderInstance[] = [],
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

describe('user-origin hard gate', () => {
  it.each([
    ['start', (ctx: DbCtx) => startStorySwap('s1', { modelId: MINILM, backend: 'local' }, ctx)],
    ['resume', (ctx: DbCtx) => resumeStorySwap('s1', ctx)],
    ['re-index', (ctx: DbCtx) => reindexStoryNow('s1', ctx)],
    ['relabel', (ctx: DbCtx) => relabelStory('s1', { modelId: MINILM, backend: 'local' }, ctx)],
  ])('rejects %s before reading or writing story state', async (_label, invoke) => {
    const { ctx } = await seedStores(storySettings({ embeddingBackend: 'local' }, MINILM, null))
    const select = vi.spyOn(ctx.db, 'select')
    vi.clearAllMocks()
    startHardGate()

    await expect(invoke(ctx)).resolves.toEqual({
      status: 'rejected',
      reason: 'generation in flight',
    })

    expect(select).not.toHaveBeenCalled()
    expect(startSwap).not.toHaveBeenCalled()
    expect(resumeSwap).not.toHaveBeenCalled()
    expect(reindexStory).not.toHaveBeenCalled()
  })
})

// A remove lists a story by its admitted target: a refused operation's must neither appear nor
// replace the target of the one in flight.
describe('admission target on a refusal', () => {
  const OTHER = 'Xenova/bge-small-en-v1.5'

  it.each([
    ['start', (ctx: DbCtx) => startStorySwap('s1', { modelId: OTHER, backend: 'local' }, ctx)],
    ['relabel', (ctx: DbCtx) => relabelStory('s1', { modelId: OTHER, backend: 'local' }, ctx)],
  ])(
    'a %s refused as busy records nothing and keeps the in-flight target',
    async (_label, invoke) => {
      const { ctx } = await seedStores(storySettings({ embeddingBackend: 'local' }, MINILM, null))
      const engine = Promise.withResolvers<'completed'>()
      vi.mocked(startSwap).mockReturnValue(engine.promise)
      const inFlight = startStorySwap('s1', { modelId: GEMMA, backend: 'local' }, ctx)
      onTestFinished(async () => {
        engine.resolve('completed')
        await inFlight
      })

      await expect(invoke(ctx)).rejects.toBeInstanceOf(SwapBusyError)

      expect(storyIdsWithAdmittedLocalTarget(OTHER)).toEqual([])
      expect(storyIdsWithAdmittedLocalTarget(GEMMA)).toEqual(['s1'])
    },
  )

  it.each([
    ['the hard gate', () => startHardGate()],
    [
      'an admitted turn',
      () => {
        const turn = Promise.withResolvers<void>()
        const admitted = withTurnAdmission('s1', () => turn.promise)
        onTestFinished(async () => {
          turn.resolve()
          await admitted
        })
      },
    ],
  ])('a start refused for %s records nothing', async (_label, block) => {
    const { ctx } = await seedStores(storySettings({ embeddingBackend: 'local' }, MINILM, null))
    block()

    await expect(startStorySwap('s1', { modelId: OTHER, backend: 'local' }, ctx)).resolves.toEqual({
      status: 'rejected',
      reason: 'generation in flight',
    })

    expect(storyIdsWithAdmittedLocalTarget(OTHER)).toEqual([])
  })
})

function settingsOf(
  sqlite: Awaited<ReturnType<typeof createTestDb>>['sqlite'],
): Record<string, unknown> {
  const row = sqlite.prepare('SELECT settings FROM stories WHERE id = ?').get('s1') as {
    settings: string
  }
  return JSON.parse(row.settings) as Record<string, unknown>
}

describe('resolveStorySwapConfig cross-backend targets', () => {
  it('resolves a provider target for a local-backend story', async () => {
    await seedStores(storySettings({ embeddingBackend: 'local' }, MINILM, null), [
      cachedProvider('prov1', [{ id: TARGET_MODEL }]),
    ])

    const resolution = resolveStorySwapConfig(
      's1',
      {
        modelId: TARGET_MODEL,
        backend: 'provider',
        providerId: 'prov1',
      },
      [],
    )

    // Resolving the target against the story's still-local backend is the
    // `model-not-installed` failure cross-backend targets exist to avoid.
    expect(resolution).toMatchObject({
      ok: true,
      config: { backend: 'provider', providerId: 'prov1', modelId: TARGET_MODEL },
    })
  })

  it('resolves a local target for a provider-backed story', async () => {
    await seedStores(storySettings({ embeddingBackend: 'provider' }, PROVIDER_MODEL, 'prov1'), [
      cachedProvider('prov1', [{ id: PROVIDER_MODEL }]),
    ])

    const resolution = resolveStorySwapConfig('s1', { modelId: MINILM, backend: 'local' }, [
      installedModel(MINILM),
    ])

    // Keeping the story's provider backend here would resolve a local model id as
    // a provider model: ok at resolve time, a 4xx on the first embed.
    expect(resolution).toMatchObject({
      ok: true,
      config: { backend: 'local', modelId: MINILM, dim: 384, documentPrefix: '', queryPrefix: '' },
    })
  })

  it('reads capabilities from the target provider, not the story provider', async () => {
    await seedStores(
      storySettings({ embeddingBackend: 'provider' }, PROVIDER_MODEL, 'prov1', 256),
      [
        cachedProvider('prov1', [
          { id: PROVIDER_MODEL, capabilities: { matryoshkaSupported: false } },
        ]),
        cachedProvider('prov2', [
          { id: TARGET_MODEL, capabilities: { matryoshkaSupported: true } },
        ]),
      ],
    )

    const resolution = resolveStorySwapConfig(
      's1',
      {
        modelId: TARGET_MODEL,
        backend: 'provider',
        providerId: 'prov2',
      },
      [],
    )

    // Capabilities looked up under the story's prov1 would miss TARGET_MODEL
    // entirely and silently drop the server-side dimensions request.
    expect(resolution).toMatchObject({
      ok: true,
      config: { providerId: 'prov2', truncation: { effectiveDim: 256, serverSide: true } },
    })
  })

  it('keeps the story locked effectiveDim rather than re-picking it', async () => {
    await seedStores(
      storySettings({ embeddingBackend: 'provider' }, PROVIDER_MODEL, 'prov1', 512),
      [cachedProvider('prov1', [{ id: PROVIDER_MODEL }])],
    )

    const resolution = resolveStorySwapConfig(
      's1',
      { modelId: PROVIDER_MODEL, backend: 'provider', providerId: 'prov1' },
      [],
    )

    expect(resolution).toMatchObject({
      ok: true,
      config: { truncation: { effectiveDim: 512, serverSide: false } },
    })
  })

  it('threads the probed provider native dimension into the resolved target config', async () => {
    await seedStores(
      storySettings({ embeddingBackend: 'provider' }, PROVIDER_MODEL, 'prov1', 512),
      [
        cachedProvider('prov1', [
          {
            id: TARGET_MODEL,
            capabilities: { embeddingDim: 1536, matryoshkaSupported: true },
          },
        ]),
      ],
    )

    const resolution = resolveStorySwapConfig(
      's1',
      { modelId: TARGET_MODEL, backend: 'provider', providerId: 'prov1' },
      [],
    )

    expect(resolution).toMatchObject({
      ok: true,
      config: {
        dim: 1536,
        truncation: { effectiveDim: 512, serverSide: true },
      },
    })
  })

  it('reports no-model for a story that is not in the store', async () => {
    await seedStores(storySettings({ embeddingBackend: 'local' }, MINILM, null))

    expect(
      resolveStorySwapConfig('missing', { modelId: MINILM, backend: 'local' }, [
        installedModel(MINILM),
      ]),
    ).toEqual({ ok: false, reason: 'no-model' })
  })
})

// retrieval.md → Edge cases. The story: provider model A (PROVIDER_MODEL) at effectiveDim 512.
describe('the swap rule: what a target keeps of the story effective dim', () => {
  const TO_A: EmbeddingTarget = {
    modelId: PROVIDER_MODEL,
    backend: 'provider',
    providerId: 'prov1',
  }
  const TO_B: EmbeddingTarget = { modelId: TARGET_MODEL, backend: 'provider', providerId: 'prov1' }
  const A_MATRYOSHKA_1536 = {
    id: PROVIDER_MODEL,
    capabilities: { matryoshkaSupported: true, embeddingDim: 1536 },
  }

  async function resolveFrom512(
    models: Parameters<typeof cachedProvider>[1],
    target: EmbeddingTarget,
    capabilityOverrides?: ProviderInstance['capabilityOverrides'],
  ) {
    await seedStores(
      storySettings({ embeddingBackend: 'provider' }, PROVIDER_MODEL, 'prov1', 512),
      [
        {
          ...cachedProvider('prov1', models),
          ...(capabilityOverrides ? { capabilityOverrides } : {}),
        },
      ],
    )
    return resolveStorySwapConfig('s1', target, [installedModel(MINILM)])
  }

  it('keeps it on another Matryoshka model whose native dim is above it', async () => {
    const resolution = await resolveFrom512(
      [
        A_MATRYOSHKA_1536,
        { id: TARGET_MODEL, capabilities: { matryoshkaSupported: true, embeddingDim: 1024 } },
      ],
      TO_B,
    )

    expect(resolution).toMatchObject({
      ok: true,
      config: {
        modelId: TARGET_MODEL,
        dim: 1024,
        truncation: { effectiveDim: 512, serverSide: true },
      },
    })
  })

  it('drops it on another model that is not Matryoshka', async () => {
    const resolution = await resolveFrom512(
      [A_MATRYOSHKA_1536, { id: TARGET_MODEL, capabilities: { embeddingDim: 1024 } }],
      TO_B,
    )

    expect(resolution).toMatchObject({
      ok: true,
      config: { modelId: TARGET_MODEL, dim: 1024, truncation: null },
    })
  })

  it('drops it on another Matryoshka model whose native dim is 512', async () => {
    const resolution = await resolveFrom512(
      [
        A_MATRYOSHKA_1536,
        { id: TARGET_MODEL, capabilities: { matryoshkaSupported: true, embeddingDim: 512 } },
      ],
      TO_B,
    )

    expect(resolution).toMatchObject({
      ok: true,
      config: { modelId: TARGET_MODEL, dim: 512, truncation: null },
    })
  })

  it('drops it on a local target, whose config carries no truncation', async () => {
    const resolution = await resolveFrom512([A_MATRYOSHKA_1536], {
      modelId: MINILM,
      backend: 'local',
    })

    expect(resolution).toEqual({
      ok: true,
      config: { backend: 'local', modelId: MINILM, dim: 384, documentPrefix: '', queryPrefix: '' },
    })
  })

  it("keeps it on the story's own model", async () => {
    const resolution = await resolveFrom512([A_MATRYOSHKA_1536], TO_A)

    expect(resolution).toMatchObject({
      ok: true,
      config: {
        modelId: PROVIDER_MODEL,
        dim: 1536,
        truncation: { effectiveDim: 512, serverSide: true },
      },
    })
  })

  it('drops it on a model whose Matryoshka support the user turned off', async () => {
    const resolution = await resolveFrom512(
      [
        A_MATRYOSHKA_1536,
        { id: TARGET_MODEL, capabilities: { matryoshkaSupported: true, embeddingDim: 1024 } },
      ],
      TO_B,
      { [TARGET_MODEL]: { matryoshkaSupported: false } },
    )

    expect(resolution).toMatchObject({
      ok: true,
      config: { modelId: TARGET_MODEL, dim: 1024, truncation: null },
    })
  })

  it.each<[number]>([[512], [384]])(
    "drops it on the story's own model once its known native dim is %s (D2)",
    async (nativeDim) => {
      const resolution = await resolveFrom512(
        [
          {
            id: PROVIDER_MODEL,
            capabilities: { matryoshkaSupported: true, embeddingDim: nativeDim },
          },
        ],
        TO_A,
      )

      expect(resolution).toMatchObject({
        ok: true,
        config: { modelId: PROVIDER_MODEL, dim: nativeDim, truncation: null },
      })
    },
  )

  it("keeps it on the story's own model while its native dim is unknown", async () => {
    const resolution = await resolveFrom512(
      [{ id: PROVIDER_MODEL, capabilities: { matryoshkaSupported: true } }],
      TO_A,
    )

    expect(resolution).toMatchObject({
      ok: true,
      config: {
        modelId: PROVIDER_MODEL,
        dim: null,
        truncation: { effectiveDim: 512, serverSide: true },
      },
    })
  })
})

describe('resolveStorySwapConfigLive', () => {
  it('resolves a local target for a provider-backed story against one listing', async () => {
    await seedStores(storySettings({ embeddingBackend: 'provider' }, PROVIDER_MODEL, 'prov1'), [
      cachedProvider('prov1', [{ id: PROVIDER_MODEL }]),
    ])
    const listInstalled = vi.fn(async () => [installedModel(MINILM)])

    await expect(
      resolveStorySwapConfigLive('s1', { modelId: MINILM, backend: 'local' }, listInstalled),
    ).resolves.toEqual({
      ok: true,
      config: { backend: 'local', modelId: MINILM, dim: 384, documentPrefix: '', queryPrefix: '' },
    })
    expect(listInstalled).toHaveBeenCalledTimes(1)
  })

  it('reads a local target missing from the listing as not installed', async () => {
    await seedStores(storySettings({ embeddingBackend: 'local' }, MINILM, null))

    await expect(
      resolveStorySwapConfigLive(
        's1',
        { modelId: GEMMA, backend: 'local' },
        vi.fn(async () => [installedModel(MINILM)]),
      ),
    ).resolves.toEqual({ ok: false, reason: 'model-not-installed', modelId: GEMMA })
  })

  it("lists nothing for a provider target, reading its provider's capabilities", async () => {
    await seedStores(
      storySettings({ embeddingBackend: 'provider' }, PROVIDER_MODEL, 'prov1', 256),
      [
        cachedProvider('prov1', [{ id: PROVIDER_MODEL }]),
        cachedProvider('prov2', [
          { id: TARGET_MODEL, capabilities: { matryoshkaSupported: true } },
        ]),
      ],
    )
    const listInstalled = vi.fn(async () => [installedModel(MINILM)])

    await expect(
      resolveStorySwapConfigLive(
        's1',
        { modelId: TARGET_MODEL, backend: 'provider', providerId: 'prov2' },
        listInstalled,
      ),
    ).resolves.toMatchObject({
      ok: true,
      config: { providerId: 'prov2', truncation: { effectiveDim: 256, serverSide: true } },
    })
    expect(listInstalled).not.toHaveBeenCalled()
  })

  it('reports no-model for a story that is not in the store, without listing', async () => {
    await seedStores(storySettings({ embeddingBackend: 'local' }, MINILM, null))
    const listInstalled = vi.fn(async () => [installedModel(MINILM)])

    await expect(
      resolveStorySwapConfigLive('missing', { modelId: MINILM, backend: 'local' }, listInstalled),
    ).resolves.toEqual({ ok: false, reason: 'no-model' })
    expect(listInstalled).not.toHaveBeenCalled()
  })
})

describe('swap entry points resolve their target live', () => {
  it('starts no swap towards a damaged install', async () => {
    const { ctx } = await seedStores(storySettings({ embeddingBackend: 'local' }, MINILM, null))
    vi.mocked(listInstalledLocal).mockResolvedValue([
      installedModel(MINILM),
      installedModel(GEMMA, { missingFiles: ['model_quantized.onnx_data'] }),
    ])

    const started = startStorySwap('s1', { modelId: GEMMA, backend: 'local' }, ctx)

    await expect(started).rejects.toBeInstanceOf(SwapConfigError)
    await expect(started).rejects.toMatchObject({ reason: 'model-files-missing' })
    await expect(started).rejects.toMatchObject({
      failure: {
        ok: false,
        reason: 'model-files-missing',
        modelId: GEMMA,
        missingFiles: ['model_quantized.onnx_data'],
        corruptMeta: false,
      },
    })
    expect(startSwap).not.toHaveBeenCalled()
  })

  it('guards a relabel onto an installed copy at its installed dim', async () => {
    const { ctx } = await seedStores(storySettings({ embeddingBackend: 'local' }, MINILM, null))
    vi.mocked(listInstalledLocal).mockResolvedValue([
      installedModel(MINILM),
      installedModel('e2e/minilm-copy', { dim: 512 }),
    ])

    await relabelStory('s1', { modelId: 'e2e/minilm-copy', backend: 'local' }, ctx)

    expect(vi.mocked(relabelModel).mock.lastCall?.[1].targetReadDim).toBe(512)
  })

  it("guards a relabel onto a damaged install at its manifest's dim", async () => {
    const { ctx } = await seedStores(storySettings({ embeddingBackend: 'local' }, MINILM, null))
    vi.mocked(listInstalledLocal).mockResolvedValue([
      installedModel(MINILM),
      installedModel('e2e/minilm-copy', { dim: 512, missingFiles: ['model.onnx'] }),
    ])

    await relabelStory('s1', { modelId: 'e2e/minilm-copy', backend: 'local' }, ctx)

    expect(vi.mocked(relabelModel).mock.lastCall?.[1].targetReadDim).toBe(512)
    expect(listInstalledLocal).toHaveBeenCalledTimes(1)
  })

  it('leaves a relabel onto a corrupt-manifest install unguarded', async () => {
    const { ctx } = await seedStores(storySettings({ embeddingBackend: 'local' }, MINILM, null))
    // A curated id, so a fallback to the catalog's dim (768) would show up as a guard.
    vi.mocked(listInstalledLocal).mockResolvedValue([
      installedModel(MINILM),
      corruptInstalledModel('onnx-community--embeddinggemma-300m-onnx'),
    ])

    await relabelStory('s1', { modelId: GEMMA, backend: 'local' }, ctx)

    expect(vi.mocked(relabelModel).mock.lastCall?.[1].targetReadDim).toBeNull()
  })

  it("guards a relabel onto a ready install with no integration row at its manifest's dim", async () => {
    const { ctx } = await seedStores(storySettings({ embeddingBackend: 'local' }, MINILM, null))
    vi.mocked(listInstalledLocal).mockResolvedValue([
      installedModel(MINILM),
      installedModel('e2e/no-integration', { source: 'catalog', dim: 512 }),
    ])

    await relabelStory('s1', { modelId: 'e2e/no-integration', backend: 'local' }, ctx)

    expect(vi.mocked(relabelModel).mock.lastCall?.[1].targetReadDim).toBe(512)
  })

  it('leaves a relabel onto a model nobody installed unguarded', async () => {
    const { ctx } = await seedStores(storySettings({ embeddingBackend: 'local' }, MINILM, null))

    await relabelStory('s1', { modelId: 'e2e/minilm-copy', backend: 'local' }, ctx)

    expect(vi.mocked(relabelModel).mock.lastCall?.[1].targetReadDim).toBeNull()
  })
})

describe('relabelStory', () => {
  it('writes model id, backend and provider id as one triple', async () => {
    // Branch-less on purpose: relabelModel's vec identity rewrite is pinned by the
    // engine tests, so this isolates the settings write the app layer owns.
    const { ctx, sqlite } = await seedStores(
      storySettings({ embeddingBackend: 'local' }, MINILM, null),
      [cachedProvider('prov1', [])],
    )

    await relabelStory(
      's1',
      { modelId: PROVIDER_MODEL, backend: 'provider', providerId: 'prov1' },
      ctx,
    )

    expect(settingsOf(sqlite)).toMatchObject({
      embedding_model_id: PROVIDER_MODEL,
      embeddingBackend: 'provider',
      embedding_provider_id: 'prov1',
    })
  })

  it('clears the provider id when relabelling onto a local target', async () => {
    const { ctx, sqlite } = await seedStores(
      storySettings({ embeddingBackend: 'provider' }, PROVIDER_MODEL, 'prov1'),
    )

    await relabelStory('s1', { modelId: MINILM, backend: 'local' }, ctx)

    const settings = settingsOf(sqlite)
    expect(settings).toMatchObject({ embedding_model_id: MINILM, embeddingBackend: 'local' })
    expect(settings.embedding_provider_id).toBeUndefined()
  })

  it('relabels onto a model the catalog has never heard of', async () => {
    const { ctx, sqlite } = await seedStores(
      storySettings({ embeddingBackend: 'local' }, MINILM, null),
    )

    // Relabel may name an uninstalled renamed local copy: an unresolvable target leaves the
    // dim guard nothing to compare, never a refusal.
    await relabelStory('s1', { modelId: 'e2e/minilm-copy', backend: 'local' }, ctx)

    expect(settingsOf(sqlite)).toMatchObject({ embedding_model_id: 'e2e/minilm-copy' })
  })

  // SwapStoryMissingError cannot tell a deleted story from a settings blob that
  // failed its schema, so the second one reports as the first: without this log,
  // an unreadable blob leaves no record of why the swap refused.
  it('logs a settings blob that failed its schema before reporting the story missing', async () => {
    const { ctx, sqlite } = await seedStores(
      storySettings({ embeddingBackend: 'local' }, MINILM, null),
    )
    sqlite
      .prepare('UPDATE stories SET settings = ? WHERE id = ?')
      .run(JSON.stringify({ embeddingBackend: 'not-a-backend' }), 's1')
    const warn = vi.spyOn(logger, 'warn')

    await expect(
      relabelStory('s1', { modelId: MINILM, backend: 'local' }, ctx),
    ).rejects.toBeInstanceOf(SwapStoryMissingError)
    expect(warn).toHaveBeenCalledWith(
      'embedder.swap_settings_unreadable',
      expect.objectContaining({ storyId: 's1' }),
    )
  })

  it.each(['', ' '])(
    'refuses a provider target whose provider id is %j, writing nothing',
    async (providerId) => {
      const { ctx, sqlite } = await seedStores(
        storySettings({ embeddingBackend: 'local' }, MINILM, null),
      )

      const relabel = relabelStory(
        's1',
        { modelId: PROVIDER_MODEL, backend: 'provider', providerId },
        ctx,
      )

      await expect(relabel).rejects.toBeInstanceOf(SwapConfigError)
      await expect(relabel).rejects.toMatchObject({ reason: 'no-provider' })
      expect(settingsOf(sqlite)).toMatchObject({
        embedding_model_id: MINILM,
        embeddingBackend: 'local',
      })
    },
  )

  it('logs a settings blob that is not JSON before reporting the story missing', async () => {
    const { ctx, sqlite } = await seedStores(
      storySettings({ embeddingBackend: 'local' }, MINILM, null),
    )
    sqlite.prepare('UPDATE stories SET settings = ? WHERE id = ?').run('not json {', 's1')
    const warn = vi.spyOn(logger, 'warn')

    await expect(
      relabelStory('s1', { modelId: MINILM, backend: 'local' }, ctx),
    ).rejects.toBeInstanceOf(SwapStoryMissingError)
    expect(warn).toHaveBeenCalledWith(
      'embedder.swap_settings_unreadable',
      expect.objectContaining({ storyId: 's1' }),
    )
  })

  it('refuses while a swap marker is set', async () => {
    const { ctx } = await seedStores({
      ...storySettings({ embeddingBackend: 'local' }, MINILM, null),
      embedding_swap_target: TARGET_MODEL,
    })

    // Relabel's pre-delete targets exactly the rows a swap has staged.
    await expect(
      relabelStory(
        's1',
        { modelId: PROVIDER_MODEL, backend: 'provider', providerId: 'prov1' },
        ctx,
      ),
    ).rejects.toBeInstanceOf(RelabelBlockedError)
  })

  it("honours the panel's Cancel landing while it runs, writing nothing", async () => {
    const { ctx, sqlite } = await seedStores(
      storySettings({ embeddingBackend: 'local' }, MINILM, null),
    )
    const engine = await vi.importActual<{ relabelModel: typeof relabelModel }>('./engine')
    vi.mocked(relabelModel).mockImplementation(async (deps, params) => {
      embedderSwapStore.requestCancel('s1')
      return engine.relabelModel(deps, params)
    })

    await relabelStory('s1', { modelId: 'e2e/minilm-copy', backend: 'local' }, ctx)

    expect(settingsOf(sqlite)).toMatchObject({ embedding_model_id: MINILM })
  })

  // The reader gates its composer on progressFor, not on the in-process lock it
  // cannot see. Without a progress entry a relabel leaves the composer live, and
  // the turn the user writes is rejected by submitTurn with no affordance.
  it('publishes swap progress for its duration', async () => {
    const { ctx } = await seedStores(storySettings({ embeddingBackend: 'local' }, MINILM, null))

    expect(embedderSwapStore.progressFor(embedderSwapStore.getState(), 's1')).toBeNull()

    let during: unknown = 'never ran'
    await relabelStory('s1', { modelId: 'e2e/minilm-copy', backend: 'local' }, {
      ...ctx,
      runInTransaction: async (ops) => {
        during = embedderSwapStore.progressFor(embedderSwapStore.getState(), 's1')
        return ctx.runInTransaction(ops)
      },
    } as DbCtx)

    // Shape, not non-null: the sentinel is a string, so `not.toBeNull()` would
    // pass even if the hook never fired.
    expect(during).toEqual({ storyId: 's1', kind: 'relabel', cancelRequested: false })
    expect(embedderSwapStore.progressFor(embedderSwapStore.getState(), 's1')).toBeNull()
  })
})

// retrieval.md → Keep on the current model: a committed switch or relabel off the app default
// declines it too, so the story-open prompt stays away until the default moves on.
describe('a switch or relabel off the app default records it declined', () => {
  const APP_DEFAULT = GEMMA

  async function seedWithAppDefault(): Promise<{
    ctx: DbCtx
    sqlite: Awaited<ReturnType<typeof createTestDb>>['sqlite']
  }> {
    const seeded = await seedStores(storySettings({ embeddingBackend: 'local' }, MINILM, null))
    await seeded.ctx.db.update(appSettings).set({ embeddingModelId: APP_DEFAULT })
    await rehydrateAppSettings(seeded.ctx.db)
    return seeded
  }

  it.each([
    ['another model', 'acme/custom', APP_DEFAULT],
    ['the app default', APP_DEFAULT, undefined],
  ] as const)(
    'a switch onto %s hands the engine its decline',
    async (_label, modelId, declined) => {
      const { ctx } = await seedWithAppDefault()
      vi.mocked(listInstalledLocal).mockResolvedValue([
        installedModel(MINILM),
        installedModel(GEMMA),
        installedModel('acme/custom', { source: 'custom-import' }),
      ])
      vi.mocked(startSwap).mockResolvedValue('completed')

      await startStorySwap('s1', { modelId, backend: 'local' }, ctx)

      expect(startSwap).toHaveBeenCalledOnce()
      expect(vi.mocked(startSwap).mock.lastCall?.[1].upgradeDeclined).toBe(declined)
    },
  )

  it('a resume hands the engine the app default, a re-index none', async () => {
    const { ctx } = await seedWithAppDefault()
    await ctx.db
      .update(stories)
      .set({
        settings: {
          ...storySettings({ embeddingBackend: 'local' }, MINILM, null),
          embedding_swap_target: 'acme/custom',
        },
      })
      .where(eq(stories.id, 's1'))
    await rehydrateStories(ctx.db)
    vi.mocked(listInstalledLocal).mockResolvedValue([
      installedModel(MINILM),
      installedModel('acme/custom', { source: 'custom-import' }),
    ])
    vi.mocked(resumeSwap).mockResolvedValue('completed')
    vi.mocked(reindexStory).mockResolvedValue('completed')

    await resumeStorySwap('s1', ctx)
    await ctx.db
      .update(stories)
      .set({ settings: storySettings({ embeddingBackend: 'local' }, MINILM, null) })
      .where(eq(stories.id, 's1'))
    await reindexStoryNow('s1', ctx)

    expect(vi.mocked(resumeSwap).mock.lastCall?.[1].upgradeDeclined).toBe(APP_DEFAULT)
    expect(vi.mocked(reindexStory).mock.lastCall?.[1].upgradeDeclined).toBeUndefined()
  })

  it.each([
    ['re-index', { embedding_swap_target: MINILM, embedding_swap_backend: 'local' }, undefined],
    ['re-index with a marker naming no backend', { embedding_swap_target: MINILM }, undefined],
    [
      'switch onto a provider copy of its model',
      {
        embedding_swap_target: MINILM,
        embedding_swap_backend: 'provider',
        embedding_swap_provider_id: 'prov1',
      },
      APP_DEFAULT,
    ],
  ] as const)('a resumed %s hands the engine its decline', async (_label, marker, declined) => {
    const { ctx } = await seedWithAppDefault()
    await ctx.db.update(appSettings).set({ providers: [cachedProvider('prov1', [{ id: MINILM }])] })
    await rehydrateAppSettings(ctx.db)
    await ctx.db
      .update(stories)
      .set({
        settings: { ...storySettings({ embeddingBackend: 'local' }, MINILM, null), ...marker },
      })
      .where(eq(stories.id, 's1'))
    await rehydrateStories(ctx.db)
    vi.mocked(listInstalledLocal).mockResolvedValue([installedModel(MINILM)])
    vi.mocked(resumeSwap).mockResolvedValue('completed')

    await resumeStorySwap('s1', ctx)

    expect(resumeSwap).toHaveBeenCalledOnce()
    expect(vi.mocked(resumeSwap).mock.lastCall?.[1].upgradeDeclined).toBe(declined)
  })

  it('a relabel off the app default records it on the story', async () => {
    const { ctx, sqlite } = await seedWithAppDefault()

    await relabelStory('s1', { modelId: 'e2e/minilm-copy', backend: 'local' }, ctx)

    expect(settingsOf(sqlite)).toMatchObject({
      embedding_model_id: 'e2e/minilm-copy',
      embedding_upgrade_declined: APP_DEFAULT,
    })
  })
})

describe('store refresh on every engine exit', () => {
  it('publishes a marker committed by a swap that then failed', async () => {
    const { ctx } = await seedStores(storySettings({ embeddingBackend: 'local' }, MINILM, null))

    vi.mocked(startSwap).mockImplementation(async () => {
      // The engine commits the marker in its own transaction before phase 1, so
      // a phase-1 failure leaves it behind.
      await ctx.runInTransaction([
        setSwapTargetOp('s1', { modelId: MINILM, backend: 'local' }, 2000),
      ])
      throw new Error('phase 1 blew up')
    })

    await expect(startStorySwap('s1', { modelId: MINILM, backend: 'local' }, ctx)).rejects.toThrow(
      'phase 1 blew up',
    )

    // Refreshing only on success leaves the panel offering a swap the DB says is
    // already pending: both buttons enabled, no Resume, every retry throwing.
    const settings = storiesStore.getStories().rows.find((row) => row.id === 's1')?.settings
    expect(settings?.embedding_swap_target).toBe(MINILM)
  })

  const definition = storyDefinitionSchema.parse({
    mode: 'adventure',
    narration: 'first',
    genre: { label: 'Fantasy', promptBody: 'high fantasy' },
    tone: { label: 'Wry', promptBody: 'wry' },
    setting: 'A keep on a hill.',
    calendarSystemId: 'gregorian',
    worldTimeOrigin: { year: 0 },
  })

  // Completes a swap of s1 whose store refresh runs `publish` as its settings read starts.
  async function swapPublishingDuringSettingsRead(ctx: DbCtx, publish: () => void): Promise<void> {
    let engineDone = false
    vi.mocked(startSwap).mockImplementation(async () => {
      await ctx.runInTransaction([
        setSwapTargetOp('s1', { modelId: MINILM, backend: 'local' }, 2000),
      ])
      engineDone = true
      return 'completed'
    })
    const select = ctx.db.select.bind(ctx.db)
    vi.spyOn(ctx.db, 'select').mockImplementation(((...args: Parameters<typeof select>) => {
      const fields: unknown = args[0]
      // The first settings-only read past the engine is the refresh's own.
      if (
        engineDone &&
        typeof fields === 'object' &&
        fields !== null &&
        Object.keys(fields).join() === 'settings'
      ) {
        engineDone = false
        publish()
      }
      return select(...args)
    }) as unknown as typeof ctx.db.select)

    await expect(startStorySwap('s1', { modelId: MINILM, backend: 'local' }, ctx)).resolves.toBe(
      'completed',
    )
  }

  // A branch switch publishes with currentStoryStore.set; a refresh spreading the story it read
  // before its settings read would put the branch left back.
  it('keeps a branch published during its settings read, carrying the new settings', async () => {
    const settings = storySettings({ embeddingBackend: 'local' }, MINILM, null)
    const { ctx } = await seedStores(settings)
    currentStoryStore.set({ storyId: 's1', branchId: 'b1', definition, settings })

    await swapPublishingDuringSettingsRead(ctx, () => {
      const open = currentStoryStore.getCurrentStory()
      if (open != null) currentStoryStore.set({ ...open, branchId: 'b2' })
    })

    const open = currentStoryStore.getCurrentStory()
    expect(open?.branchId).toBe('b2')
    expect(open?.settings.embedding_swap_target).toBe(MINILM)
  })

  it("leaves a story opened during its settings read on that story's own settings", async () => {
    const settings = storySettings({ embeddingBackend: 'local' }, MINILM, null)
    const { ctx } = await seedStores(settings)
    currentStoryStore.set({ storyId: 's1', branchId: 'b1', definition, settings })
    const otherSettings = storySettings({ embeddingBackend: 'local' }, null, null)

    await swapPublishingDuringSettingsRead(ctx, () => {
      currentStoryStore.open({ storyId: 's2', branchId: 'b9', definition, settings: otherSettings })
    })

    const open = currentStoryStore.getCurrentStory()
    expect(open?.storyId).toBe('s2')
    expect(open?.settings).toStrictEqual(otherSettings)
  })
})

describe('refreshEmbeddingStatus per story', () => {
  const settings = storySettings({ embeddingBackend: 'local' }, MINILM, null)
  // Stale entities per branch as the stubbed bridge counts them; the four other kinds count 0.
  const staleEntities = new Map<string, number>()
  let held: { branchId: string; reached: () => void; released: Promise<void> } | null = null

  beforeEach(() => {
    embeddingStatusStore.__reset()
    staleEntities.clear()
    held = null
  })

  // Two stories with a branch each. The count reads through the platform bridge, stubbed here; a
  // held query reads its count before it waits, so it returns the count it saw.
  async function seedTwoStories(): Promise<DbCtx> {
    const { ctx, sqlite } = await seedStores(settings)
    sqlite
      .prepare(
        'INSERT INTO stories (id, title, settings, created_at, updated_at) VALUES (?,?,?,?,?)',
      )
      .run('s2', 'S2', JSON.stringify(settings), 1000, 1000)
    await ctx.db.insert(branches).values([
      { id: 'b1', storyId: 's1', name: 'main', createdAt: 1000 },
      { id: 'b2', storyId: 's2', name: 'main', createdAt: 1000 },
    ])
    vi.stubGlobal('window', {
      aventurasDb: {
        query: async (sql: string, params: unknown[]) => {
          if (!sql.includes(' FROM entities ')) return { rows: [[0]] }
          const branchId = String(params[0])
          const count = staleEntities.get(branchId) ?? 0
          if (held?.branchId === branchId) {
            const gate = held
            held = null
            gate.reached()
            await gate.released
          }
          return { rows: [[count]] }
        },
      },
    })
    return ctx
  }

  // Holds the branch's next entities count until `release`; `reached` settles once it waits.
  function holdNextCount(branchId: string): { reached: Promise<void>; release: () => void } {
    let reached = (): void => {}
    let release = (): void => {}
    const reachedPromise = new Promise<void>((resolve) => {
      reached = resolve
    })
    const released = new Promise<void>((resolve) => {
      release = resolve
    })
    held = { branchId, reached, released }
    return { reached: reachedPromise, release }
  }

  const shown = (storyId: string): number =>
    embeddingStatusStore.staleTotalFor(embeddingStatusStore.getState(), storyId)

  it("keeps a story's count when another story's is written", async () => {
    const ctx = await seedTwoStories()
    staleEntities.set('b1', 4).set('b2', 6)

    await refreshEmbeddingStatus('s1', ctx)
    await refreshEmbeddingStatus('s2', ctx)

    expect(shown('s1')).toBe(4)
    expect(shown('s2')).toBe(6)
  })

  it('drops an earlier count for a story that resolves after a newer one for it', async () => {
    const ctx = await seedTwoStories()
    staleEntities.set('b1', 3)
    const slow = holdNextCount('b1')
    const earlier = refreshEmbeddingStatus('s1', ctx)
    await slow.reached

    staleEntities.set('b1', 9)
    await refreshEmbeddingStatus('s1', ctx)
    expect(shown('s1')).toBe(9)

    slow.release()
    await earlier
    expect(shown('s1')).toBe(9)
  })

  it('keeps a newer count when an earlier one for the same story resolves first', async () => {
    const ctx = await seedTwoStories()
    staleEntities.set('b1', 3)
    const slow = holdNextCount('b1')
    const earlier = refreshEmbeddingStatus('s1', ctx)
    await slow.reached

    staleEntities.set('b1', 9)
    const slowNewer = holdNextCount('b1')
    const newer = refreshEmbeddingStatus('s1', ctx)
    await slowNewer.reached

    slow.release()
    await earlier
    slowNewer.release()
    await newer

    expect(shown('s1')).toBe(9)
  })

  it("lands a story's pending count when another story's count finishes first", async () => {
    const ctx = await seedTwoStories()
    staleEntities.set('b1', 3).set('b2', 6)
    const slow = holdNextCount('b1')
    const forS1 = refreshEmbeddingStatus('s1', ctx)
    await slow.reached

    await refreshEmbeddingStatus('s2', ctx)
    slow.release()
    await forS1

    expect(shown('s1')).toBe(3)
    expect(shown('s2')).toBe(6)
  })

  it('publishes no count for a story forgotten while its refresh runs', async () => {
    const ctx = await seedTwoStories()
    staleEntities.set('b1', 4)
    const slow = holdNextCount('b1')
    const straddling = refreshEmbeddingStatus('s1', ctx)
    await slow.reached

    forgetEmbeddingStatus('s1')
    slow.release()
    await straddling

    expect(embeddingStatusStore.getState().staleByStory).toEqual({})
  })

  it('publishes a refresh begun after the story was forgotten', async () => {
    const ctx = await seedTwoStories()
    staleEntities.set('b1', 4)
    const slow = holdNextCount('b1')
    const straddling = refreshEmbeddingStatus('s1', ctx)
    await slow.reached
    forgetEmbeddingStatus('s1')
    slow.release()
    await straddling

    await refreshEmbeddingStatus('s1', ctx)

    expect(shown('s1')).toBe(4)
  })

  // A batch for s1 commits after the user opened s2: s1's About pill must not keep its old count.
  it('recounts a drained story that is no longer the open one', async () => {
    const ctx = await seedTwoStories()
    staleEntities.set('b1', 3)
    await refreshEmbeddingStatus('s1', ctx)
    expect(shown('s1')).toBe(3)
    staleEntities.set('b1', 0)
    currentStoryStore.set({
      storyId: 's2',
      branchId: 'b2',
      definition: storyDefinitionSchema.parse({
        mode: 'adventure',
        narration: 'first',
        genre: { label: 'Fantasy', promptBody: 'high fantasy' },
        tone: { label: 'Wry', promptBody: 'wry' },
        setting: 'A keep on a hill.',
        calendarSystemId: 'gregorian',
        worldTimeOrigin: { year: 0 },
      }),
      settings,
    })
    buildDrainController(ctx)
    const deps = vi.mocked(createDrainController).mock.calls.at(-1)?.[0]
    if (deps === undefined) throw new Error('buildDrainController built no controller')

    deps.onDrained('s1')

    await vi.waitFor(() => expect(embeddingStatusStore.getState().staleByStory).toEqual({}))
  })
})

describe('storyVectorDims', () => {
  it("names the dim families holding the story's vectors under the model, across its branches", async () => {
    const { db, sqlite, runInTransaction } = await createTestDb()
    sqlite
      .prepare('INSERT INTO stories (id, title, created_at, updated_at) VALUES (?,?,?,?)')
      .run('s1', 'S', 1, 1)
    sqlite
      .prepare('INSERT INTO stories (id, title, created_at, updated_at) VALUES (?,?,?,?)')
      .run('s2', 'S2', 1, 1)
    await db.insert(branches).values([
      { id: 'b1', storyId: 's1', name: 'main', createdAt: 1 },
      { id: 'b2', storyId: 's1', name: 'fork', createdAt: 2 },
      { id: 'b3', storyId: 's2', name: 'main', createdAt: 1 },
    ])
    const plant = async (branchId: string, modelId: string, dim: number) => {
      await ensureVecTables(dim, async (sql) => {
        sqlite.exec(sql)
      })
      plantVec(sqlite, {
        kind: 'entity',
        id: `e_${branchId}`,
        branchId,
        modelId,
        dim,
        sourceHash: sourceHash('h'),
        vector: packFloat32(new Float32Array(dim)),
      })
    }
    await plant('b1', MINILM, 384)
    await plant('b2', MINILM, 768)
    await plant('b3', MINILM, 512)
    await plant('b1', GEMMA, 1024)
    vi.stubGlobal('window', {
      aventurasDb: {
        query: async (sql: string, params: unknown[]) => ({
          rows: (sqlite.prepare(sql).all(...(params as string[])) as object[]).map((row) =>
            Object.values(row),
          ),
        }),
      },
    })

    await expect(storyVectorDims('s1', MINILM, { db, runInTransaction })).resolves.toEqual([
      384, 768,
    ])
  })
})

describe('cancelStorySwap outcome', () => {
  it('reports nothing-pending when no swap is in flight and no marker is set', async () => {
    const { ctx } = await seedStores(storySettings({ embeddingBackend: 'local' }, MINILM, null))

    await expect(cancelStorySwap('s1', ctx)).resolves.toBe('nothing-pending')
  })

  it('reports already-completed when the run finished past its last cancel poll', async () => {
    const { ctx } = await seedStores(storySettings({ embeddingBackend: 'local' }, MINILM, null))
    vi.mocked(startSwap).mockResolvedValue('completed')

    // Cancel races a run that completes: awaiting it returns, but nothing was
    // unwound and the model changed. Reporting void here read as success.
    const run = startStorySwap('s1', { modelId: MINILM, backend: 'local' }, ctx)
    const outcome = await cancelStorySwap('s1', ctx)
    await run

    expect(outcome).toBe('already-completed')
  })

  it('cancels a run whose cancel lands while its target resolves', async () => {
    const { ctx } = await seedStores(storySettings({ embeddingBackend: 'local' }, MINILM, null))
    let releaseListing: () => void = () => {}
    vi.mocked(listInstalledLocal).mockImplementation(
      () =>
        new Promise((resolve) => {
          releaseListing = () => resolve([installedModel(MINILM), installedModel(GEMMA)])
        }),
    )
    vi.mocked(startSwap).mockImplementation(async (deps) =>
      deps.isCancelRequested() ? 'cancelled' : 'completed',
    )

    const run = startStorySwap('s1', { modelId: GEMMA, backend: 'local' }, ctx)
    await vi.waitFor(() => expect(listInstalledLocal).toHaveBeenCalledOnce())
    const cancelled = cancelStorySwap('s1', ctx)
    releaseListing()

    expect(await cancelled).toBe('cancelled')
    expect(await run).toBe('cancelled')
  })

  it('reports cancelled for a relabel stopped before its batch', async () => {
    const { ctx, sqlite } = await seedStores(
      storySettings({ embeddingBackend: 'local' }, MINILM, null),
    )
    const engine = await vi.importActual<{ relabelModel: typeof relabelModel }>('./engine')
    let releaseEngine: () => void = () => {}
    const engineGate = new Promise<void>((resolve) => {
      releaseEngine = resolve
    })
    vi.mocked(relabelModel).mockImplementation(async (deps, params) => {
      await engineGate
      return engine.relabelModel(deps, params)
    })

    const relabel = relabelStory('s1', { modelId: 'e2e/minilm-copy', backend: 'local' }, ctx)
    await vi.waitFor(() => expect(relabelModel).toHaveBeenCalledOnce())
    const cancelled = cancelStorySwap('s1', ctx)
    releaseEngine()

    expect(await cancelled).toBe('cancelled')
    expect(await relabel).toBe('cancelled')
    expect(settingsOf(sqlite)).toMatchObject({ embedding_model_id: MINILM })
  })

  it('falls through to a direct unwind when the run rejected before its poll', async () => {
    const { ctx } = await seedStores(storySettings({ embeddingBackend: 'local' }, MINILM, null))
    vi.mocked(startSwap).mockImplementation(async () => {
      // The engine commits the marker before phase 1, so a throw here leaves it.
      await ctx.runInTransaction([
        setSwapTargetOp('s1', { modelId: MINILM, backend: 'local' }, 2000),
      ])
      throw new Error('provider down')
    })

    const run = startStorySwap('s1', { modelId: MINILM, backend: 'local' }, ctx).catch(() => {})
    const outcome = await cancelStorySwap('s1', ctx)
    await run

    // Swallowing the rejection and returning would have left this marker set
    // while telling the user the cancel worked.
    expect(outcome).toBe('cancelled')
    const settings = storiesStore.getStories().rows.find((row) => row.id === 's1')?.settings
    expect(settings?.embedding_swap_target).toBeUndefined()
  })
})

describe('lastErrorByStory', () => {
  const TARGET: EmbeddingTarget = {
    modelId: TARGET_MODEL,
    backend: 'provider',
    providerId: 'prov1',
  }
  const PROVIDERS = [cachedProvider('prov1', [{ id: PROVIDER_MODEL }, { id: TARGET_MODEL }])]
  // A provider target resolves without reading the installed models.
  const onProvider = (): StorySettings =>
    storySettings({ embeddingBackend: 'provider' }, PROVIDER_MODEL, 'prov1')
  const lastError = (): string | undefined =>
    embedderSwapStore.getState().lastErrorByStory.get('s1')

  it.each([
    [
      'start',
      (ctx: DbCtx) => startStorySwap('s1', TARGET, ctx),
      () => vi.mocked(startSwap).mockRejectedValue(new Error('provider down')),
    ],
    [
      'resume',
      (ctx: DbCtx) => resumeStorySwap('s1', ctx),
      () => vi.mocked(resumeSwap).mockRejectedValue(new Error('provider down')),
    ],
    [
      're-index',
      (ctx: DbCtx) => reindexStoryNow('s1', ctx),
      () => vi.mocked(reindexStory).mockRejectedValue(new Error('provider down')),
    ],
  ])('a %s that fails records its message', async (_label, invoke, failEngine) => {
    const { ctx } = await seedStores(
      { ...onProvider(), embedding_swap_target: TARGET_MODEL },
      PROVIDERS,
    )
    failEngine()

    await expect(invoke(ctx)).rejects.toThrow('provider down')

    expect(lastError()).toBe('provider down')
  })

  it('the next start clears an older error before the engine runs', async () => {
    const { ctx } = await seedStores(onProvider(), PROVIDERS)
    embedderSwapStore.setLastError('s1', 'older failure')
    let seenByEngine: string | undefined = 'engine never ran'
    vi.mocked(startSwap).mockImplementation(async () => {
      seenByEngine = lastError()
      return 'completed'
    })

    await expect(startStorySwap('s1', TARGET, ctx)).resolves.toBe('completed')

    expect(seenByEngine).toBeUndefined()
  })

  it('a completion clears an error recorded while the run was in flight', async () => {
    const { ctx } = await seedStores(onProvider(), PROVIDERS)
    vi.mocked(startSwap).mockImplementation(async () => {
      embedderSwapStore.setLastError('s1', 'recorded mid-run')
      return 'completed'
    })

    await expect(startStorySwap('s1', TARGET, ctx)).resolves.toBe('completed')

    expect(lastError()).toBeUndefined()
  })

  it('a run that stops on a cancel records nothing', async () => {
    const { ctx } = await seedStores(onProvider(), PROVIDERS)
    vi.mocked(startSwap).mockResolvedValue('cancelled')

    await expect(startStorySwap('s1', TARGET, ctx)).resolves.toBe('cancelled')

    expect(lastError()).toBeUndefined()
  })

  it('a busy rejection neither records nor clears', async () => {
    const { ctx } = await seedStores(onProvider(), PROVIDERS)
    embedderSwapStore.setLastError('s1', 'older failure')
    let release: () => void = () => {}
    const held = runExclusive(
      's1',
      () =>
        new Promise<void>((resolve) => {
          release = resolve
        }),
    )

    await expect(startStorySwap('s1', TARGET, ctx)).rejects.toBeInstanceOf(SwapBusyError)
    release()
    await held

    expect(lastError()).toBe('older failure')
  })

  it('the generation-in-flight rejection neither records nor clears', async () => {
    const { ctx } = await seedStores(onProvider(), PROVIDERS)
    embedderSwapStore.setLastError('s1', 'older failure')
    startHardGate()

    await expect(startStorySwap('s1', TARGET, ctx)).resolves.toEqual({
      status: 'rejected',
      reason: 'generation in flight',
    })

    expect(lastError()).toBe('older failure')
  })

  it('a cancel clears it', async () => {
    const { ctx } = await seedStores(onProvider(), PROVIDERS)
    embedderSwapStore.setLastError('s1', 'older failure')

    await expect(cancelStorySwap('s1', ctx)).resolves.toBe('nothing-pending')

    expect(lastError()).toBeUndefined()
  })

  it('a cancel waiting on a run that fails clears the error that run records', async () => {
    const { ctx } = await seedStores(onProvider(), PROVIDERS)
    vi.mocked(startSwap).mockImplementation(async () => {
      // The engine commits the marker before phase 1, so a throw here leaves it.
      await ctx.runInTransaction([setSwapTargetOp('s1', TARGET, 2000)])
      throw new Error('provider down')
    })

    const run = startStorySwap('s1', TARGET, ctx).catch(() => {})
    const outcome = await cancelStorySwap('s1', ctx)
    await run

    expect(outcome).toBe('cancelled')
    expect(lastError()).toBeUndefined()
  })

  it('a run that fails because its story is gone records nothing for it', async () => {
    const { ctx, sqlite } = await seedStores(onProvider(), PROVIDERS)
    const listTables = async (): Promise<string[]> =>
      (
        sqlite.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all() as {
          name: string
        }[]
      ).map((row) => row.name)
    const engine = Promise.withResolvers<'completed'>()
    vi.mocked(startSwap).mockReturnValue(engine.promise)
    const run = startStorySwap('s1', TARGET, ctx)
    const settled = run.catch(() => {})
    onTestFinished(async () => {
      engine.reject(new SwapStoryMissingError('s1'))
      await settled
    })

    await vi.waitFor(() => expect(startSwap).toHaveBeenCalledOnce())
    // The app's delete refuses a story whose swap runs; the row goes behind its back here.
    await expect(deleteStory('s1', ctx, listTables)).resolves.toEqual({
      status: 'rejected',
      code: 'swap-pending',
    })
    sqlite.prepare("DELETE FROM stories WHERE id = 's1'").run()
    engine.reject(new SwapStoryMissingError('s1'))

    await expect(run).rejects.toBeInstanceOf(SwapStoryMissingError)
    expect(lastError()).toBeUndefined()
  })
})

describe('cancelStorySwap from the marker alone', () => {
  it('cancels a marker whose local target is not installed, without listing or resolving it', async () => {
    const { ctx } = await seedStores({
      ...storySettings({ embeddingBackend: 'local' }, MINILM, null),
      embedding_swap_target: 'acme/custom-embedder',
      embedding_swap_source_dim: 384,
      embedding_swap_target_dim: 1024,
    })
    vi.mocked(cancelSwap).mockImplementationOnce(async () => {})

    await expect(cancelStorySwap('s1', ctx)).resolves.toBe('cancelled')

    expect(vi.mocked(cancelSwap).mock.lastCall?.[1]).toEqual({
      storyId: 's1',
      branchIds: [],
      targetModelId: 'acme/custom-embedder',
      currentModelId: MINILM,
      sourceDim: 384,
      targetDim: 1024,
    })
    expect(listInstalledLocal).not.toHaveBeenCalled()
  })
})

describe('resolveDrainConfig swap guards', () => {
  const definition = storyDefinitionSchema.parse({
    mode: 'adventure',
    narration: 'first',
    genre: { label: 'Fantasy', promptBody: 'high fantasy' },
    tone: { label: 'Wry', promptBody: 'wry' },
    setting: 'A keep on a hill.',
    calendarSystemId: 'gregorian',
    worldTimeOrigin: { year: 0 },
  })

  it('refuses to drain while an embedder op holds the story lock', async () => {
    const settings = storySettings({ embeddingBackend: 'local' }, MINILM, null)
    await seedStores(settings)
    currentStoryStore.set({ storyId: 's1', branchId: 'b1', definition, settings })
    expect(resolveDrainConfig('s1', [installedModel(MINILM)]).ok).toBe(true)

    let release: () => void = () => {}
    const gate = new Promise<void>((resolve) => {
      release = resolve
    })
    const held = runExclusive('s1', () => gate)

    // The open-story snapshot cannot see the swap: the marker reaches this store
    // only after the engine settles, which is exactly when it stops mattering.
    expect(currentStoryStore.getCurrentStory()?.settings.embedding_swap_target).toBeUndefined()
    expect(resolveDrainConfig('s1', [installedModel(MINILM)])).toEqual({
      ok: false,
      reason: 'no-model',
    })

    release()
    await held
    expect(resolveDrainConfig('s1', [installedModel(MINILM)]).ok).toBe(true)
  })

  it('still refuses for a crash-recovered marker with no run in flight', async () => {
    const settings = {
      ...storySettings({ embeddingBackend: 'local' }, MINILM, null),
      embedding_swap_target: MINILM,
    }
    await seedStores(settings)
    currentStoryStore.set({ storyId: 's1', branchId: 'b1', definition, settings })

    expect(resolveDrainConfig('s1', [installedModel(MINILM)])).toEqual({
      ok: false,
      reason: 'no-model',
    })
  })
})

describe('readStorySwapPending', () => {
  const definition = storyDefinitionSchema.parse({
    mode: 'adventure',
    narration: 'first',
    genre: { label: 'Fantasy', promptBody: 'high fantasy' },
    tone: { label: 'Wry', promptBody: 'wry' },
    setting: 'A keep on a hill.',
    calendarSystemId: 'gregorian',
    worldTimeOrigin: { year: 0 },
  })
  const settings = storySettings({ embeddingBackend: 'local' }, MINILM, null)

  // Raw inserts: a corrupt blob can't go through drizzle's JSON column.
  async function seedStories(blobs: Record<string, string>): Promise<DbCtx> {
    const { db, sqlite, runInTransaction } = await createTestDb()
    const insert = sqlite.prepare(
      'INSERT INTO stories (id, title, settings, created_at, updated_at) VALUES (?,?,?,?,?)',
    )
    for (const [id, blob] of Object.entries(blobs)) insert.run(id, id, blob, 1000, 1000)
    return { db, runInTransaction }
  }

  // The engine's own marker write.
  const storeMarker = (ctx: DbCtx, storyId: string) =>
    ctx.runInTransaction([setSwapTargetOp(storyId, { modelId: MINILM, backend: 'local' }, 2000)])

  it('reads a stored marker on a story the open-story store does not hold', async () => {
    const ctx = await seedStories({ s1: JSON.stringify(settings), s2: JSON.stringify(settings) })
    await storeMarker(ctx, 's1')
    currentStoryStore.set({ storyId: 's2', branchId: 'b9', definition, settings })

    expect(isStorySwapPending('s1')).toBe(false)
    await expect(readStorySwapPending(ctx.db, 's1')).resolves.toBe(true)
    await expect(readStorySwapPending(ctx.db, 's2')).resolves.toBe(false)
  })

  it('reads a stored marker with no story open', async () => {
    const ctx = await seedStories({ s1: JSON.stringify(settings) })
    await storeMarker(ctx, 's1')
    expect(currentStoryStore.getCurrentStory()).toBeNull()

    expect(isStorySwapPending('s1')).toBe(false)
    await expect(readStorySwapPending(ctx.db, 's1')).resolves.toBe(true)
  })

  it('reads false for a story with no marker, and once a marker is cleared', async () => {
    const ctx = await seedStories({ s1: JSON.stringify(settings) })
    await expect(readStorySwapPending(ctx.db, 's1')).resolves.toBe(false)

    await storeMarker(ctx, 's1')
    await expect(readStorySwapPending(ctx.db, 's1')).resolves.toBe(true)
    await ctx.runInTransaction([clearSwapTargetOp('s1', 3000)])
    await expect(readStorySwapPending(ctx.db, 's1')).resolves.toBe(false)
  })

  it('reads a corrupt settings blob as no marker, without throwing', async () => {
    const ctx = await seedStories({ s1: '{not json' })
    await expect(readStorySwapPending(ctx.db, 's1')).resolves.toBe(false)
  })

  it('reads false for a story with no row', async () => {
    const ctx = await seedStories({})
    await expect(readStorySwapPending(ctx.db, 'missing')).resolves.toBe(false)
  })

  it('reads a swap in flight before any marker is stored, and not once it settles', async () => {
    const ctx = await seedStories({ s1: JSON.stringify(settings) })
    let release: () => void = () => {}
    const gate = new Promise<void>((resolve) => {
      release = resolve
    })
    const held = runExclusive('s1', () => gate)
    try {
      await expect(readStorySwapPending(ctx.db, 's1')).resolves.toBe(true)
    } finally {
      release()
      await held
    }
    await expect(readStorySwapPending(ctx.db, 's1')).resolves.toBe(false)
  })

  it('reads a swap admitted while the row is being read', async () => {
    const ctx = await seedStories({ s1: JSON.stringify(settings) })
    let release: () => void = () => {}
    const gate = new Promise<void>((resolve) => {
      release = resolve
    })
    const read = readStorySwapPending(ctx.db, 's1')
    const held = runExclusive('s1', () => gate)
    try {
      await expect(read).resolves.toBe(true)
    } finally {
      release()
      await held
    }
  })
})

describe('swapMarkerStored', () => {
  // s1 marked, s2 unmarked with a branch, s3 corrupt; raw inserts, as readStorySwapPending's.
  async function seedMarked(): Promise<DbCtx['db']> {
    const { db, sqlite } = await createTestDb()
    const insert = sqlite.prepare(
      'INSERT INTO stories (id, title, settings, created_at, updated_at) VALUES (?,?,?,?,?)',
    )
    insert.run('s1', 's1', JSON.stringify({ embedding_swap_target: MINILM }), 1000, 1000)
    insert.run('s2', 's2', JSON.stringify({ embedding_swap_target: null }), 1000, 1000)
    insert.run('s3', 's3', '{not json', 1000, 1000)
    sqlite
      .prepare('INSERT INTO branches (id, story_id, name, created_at) VALUES (?,?,?,?)')
      .run('b2', 's2', 'main', 1000)
    return db
  }

  it('reads a stored marker from a query over another table, a corrupt blob as none', async () => {
    const db = await seedMarked()
    const marked = (storyId: string) =>
      db.select({ marked: swapMarkerStored(storyId) }).from(branches)

    await expect(marked('s1')).resolves.toEqual([{ marked: true }])
    await expect(marked('s2')).resolves.toEqual([{ marked: false }])
    await expect(marked('s3')).resolves.toEqual([{ marked: false }])
    await expect(marked('missing')).resolves.toEqual([{ marked: false }])
  })

  it("reads its own story's row, not the row of a query over stories", async () => {
    const db = await seedMarked()
    const under = (outer: string, storyId: string) =>
      db
        .select({ id: stories.id, marked: swapMarkerStored(storyId) })
        .from(stories)
        .where(eq(stories.id, outer))

    await expect(under('s2', 's1')).resolves.toEqual([{ id: 's2', marked: true }])
    await expect(under('s1', 's2')).resolves.toEqual([{ id: 's1', marked: false }])
  })
})

describe('crash recovery resolves its target from the marker', () => {
  function captureResume(): { seen: () => SwapParams | undefined } {
    let params: SwapParams | undefined
    vi.mocked(resumeSwap).mockImplementation(async (_deps, p) => {
      params = p
      return 'completed'
    })
    return { seen: () => params }
  }

  it('resumes a cross-backend swap against the marker backend, not the story backend', async () => {
    const { ctx } = await seedStores(
      {
        ...storySettings({ embeddingBackend: 'local' }, MINILM, null),
        embedding_swap_target: TARGET_MODEL,
        embedding_swap_backend: 'provider',
        embedding_swap_provider_id: 'prov1',
      },
      [cachedProvider('prov1', [{ id: TARGET_MODEL }])],
    )
    const { seen } = captureResume()

    await expect(resumeStorySwap('s1', ctx)).resolves.toBe('completed')

    // The marker is the only crash record; resolving it against the story's local backend
    // fails `model-not-installed`, wedging resume and disabling every other action.
    expect(seen()?.targetConfig).toMatchObject({
      backend: 'provider',
      providerId: 'prov1',
      modelId: TARGET_MODEL,
    })
    expect(seen()?.currentModelId).toBe(MINILM)
    expect(seen()?.sourceDim).toBeUndefined()
    expect(seen()?.targetDim).toBeUndefined()
  })

  it('threads persisted swap dimensions into resume parameters', async () => {
    const { ctx } = await seedStores({
      ...storySettings({ embeddingBackend: 'local' }, MINILM, null),
      embedding_swap_target: MINILM,
      embedding_swap_source_dim: 384,
      embedding_swap_target_dim: 768,
    })
    const { seen } = captureResume()

    await expect(resumeStorySwap('s1', ctx)).resolves.toBe('completed')

    expect(seen()).toMatchObject({ sourceDim: 384, targetDim: 768 })
  })

  it('treats an absent swap backend as the story own backend', async () => {
    const { ctx } = await seedStores({
      ...storySettings({ embeddingBackend: 'local' }, MINILM, null),
      embedding_swap_target: MINILM,
    })
    const { seen } = captureResume()

    await expect(resumeStorySwap('s1', ctx)).resolves.toBe('completed')

    // Markers written before cross-backend swaps carry no backend at all; they
    // have to keep resolving rather than needing a migration.
    expect(seen()?.targetConfig).toMatchObject({ backend: 'local', modelId: MINILM })
  })

  it('refuses to resume a provider marker that names no provider', async () => {
    const { ctx } = await seedStores(
      {
        ...storySettings({ embeddingBackend: 'local' }, MINILM, null),
        embedding_swap_target: TARGET_MODEL,
        embedding_swap_backend: 'provider',
      },
      [cachedProvider('prov1', [{ id: TARGET_MODEL }])],
    )

    const resumed = resumeStorySwap('s1', ctx)

    await expect(resumed).rejects.toBeInstanceOf(SwapConfigError)
    await expect(resumed).rejects.toMatchObject({ reason: 'no-provider' })
    expect(resumeSwap).not.toHaveBeenCalled()
  })

  it('refuses to re-index a provider story that names no provider', async () => {
    const { ctx } = await seedStores(
      storySettings({ embeddingBackend: 'provider' }, PROVIDER_MODEL, null),
      [cachedProvider('prov1', [{ id: PROVIDER_MODEL }])],
    )

    const reindexed = reindexStoryNow('s1', ctx)

    await expect(reindexed).rejects.toBeInstanceOf(SwapConfigError)
    await expect(reindexed).rejects.toMatchObject({ reason: 'no-provider' })
    expect(reindexStory).not.toHaveBeenCalled()
  })

  it('refuses to resume a story with no marker', async () => {
    const { ctx } = await seedStores(storySettings({ embeddingBackend: 'local' }, MINILM, null))

    await expect(resumeStorySwap('s1', ctx)).rejects.toBeInstanceOf(SwapNotInProgressError)
    expect(resumeSwap).not.toHaveBeenCalled()
  })

  it('cancels a crash-recovered swap from the marker with no loop running', async () => {
    const { ctx } = await seedStores(
      {
        ...storySettings({ embeddingBackend: 'local' }, MINILM, null),
        embedding_swap_target: TARGET_MODEL,
        embedding_swap_backend: 'provider',
        embedding_swap_provider_id: 'prov1',
        embedding_swap_source_dim: 384,
        embedding_swap_target_dim: 1536,
      },
      [cachedProvider('prov1', [{ id: TARGET_MODEL }])],
    )

    // The real unwind needs a vec0 bridge this layer's tests do not have.
    vi.mocked(cancelSwap).mockImplementationOnce(async () => {})

    await expect(cancelStorySwap('s1', ctx)).resolves.toBe('cancelled')

    expect(vi.mocked(cancelSwap).mock.lastCall?.[1]).toMatchObject({
      storyId: 's1',
      targetModelId: TARGET_MODEL,
      currentModelId: MINILM,
      sourceDim: 384,
      targetDim: 1536,
    })
  })

  it('re-indexes on the story own backend, not a bare model id', async () => {
    const { ctx } = await seedStores(
      storySettings({ embeddingBackend: 'provider' }, PROVIDER_MODEL, 'prov1'),
      [cachedProvider('prov1', [{ id: PROVIDER_MODEL }])],
    )
    let params: SwapParams | undefined
    vi.mocked(reindexStory).mockImplementation(async (_deps, p) => {
      params = p
      return 'completed'
    })

    await expect(reindexStoryNow('s1', ctx)).resolves.toBe('completed')

    // Dropping the backend here resolves a provider model as a local one.
    expect(params?.targetConfig).toMatchObject({
      backend: 'provider',
      providerId: 'prov1',
      modelId: PROVIDER_MODEL,
    })
  })
})

describe('composeRetrievalEmbedDeps', () => {
  const LOCAL_CONFIG: EmbedderConfig = {
    backend: 'local',
    modelId: MINILM,
    dim: 384,
    documentPrefix: '',
    queryPrefix: '',
  }
  const PROVIDER_CONFIG: EmbedderConfig = {
    backend: 'provider',
    providerId: 'prov1',
    modelId: PROVIDER_MODEL,
    dim: 1536,
    truncation: null,
  }

  it('embeds the query stack at query intent, never document', async () => {
    vi.mocked(embedTexts).mockResolvedValue({ vectors: [], dim: 384, truncated: [] })

    await composeRetrievalEmbedDeps(LOCAL_CONFIG, 'act_1').embedTexts(['q1', 'q2'])

    // The whole argument list, because the intent is the load-bearing one: the
    // local model's query prefix is what puts these vectors in the same space as
    // the stored rows, and 'document' would degrade every similarity silently.
    expect(embedTexts).toHaveBeenCalledWith(LOCAL_CONFIG, ['q1', 'q2'], 'query', {
      provider: undefined,
      abortSignal: undefined,
      actionId: 'act_1',
    })
  })

  it("warns under the run's id, naming the query, when the model cut one", async () => {
    const warn = vi.spyOn(logger, 'warn').mockImplementation(() => {})
    const cut = { vectors: [], dim: 384, truncated: [0] }
    vi.mocked(embedTexts).mockResolvedValue(cut)

    const embedded = composeRetrievalEmbedDeps(LOCAL_CONFIG, 'act_1').embedTexts(['q1', 'q2'])

    await expect(embedded).resolves.toBe(cut)
    expect(warn.mock.calls).toEqual([
      [
        'embedder.input_truncated',
        { modelId: MINILM, count: 1, intent: 'query', texts: [0] },
        { actionId: 'act_1' },
      ],
    ])
  })

  it('resolves the provider instance a provider-backed config is served by', async () => {
    await seedStores(storySettings({ embeddingBackend: 'provider' }, PROVIDER_MODEL, 'prov1'), [
      cachedProvider('prov1', [{ id: PROVIDER_MODEL }]),
    ])
    vi.mocked(embedTexts).mockResolvedValue({ vectors: [], dim: 1536, truncated: [] })

    await composeRetrievalEmbedDeps(PROVIDER_CONFIG, 'act_1').embedTexts(['q1'])

    // Positive control against the `undefined` the local case asserts above: a
    // dropped providerFor() would send a provider embed with no instance to call.
    expect(embedTexts).toHaveBeenCalledWith(PROVIDER_CONFIG, ['q1'], 'query', {
      provider: expect.objectContaining({ id: 'prov1' }),
      abortSignal: undefined,
      actionId: 'act_1',
    })
  })

  it('unwraps the ops from a row embed and keeps the raw-DDL seam', async () => {
    const ops = [{ sql: 'INSERT INTO entities_vec VALUES (?)', params: ['x'] }]
    vi.mocked(embedRowsToVecOps).mockResolvedValue({ ops, dim: 384 })
    const rows: EmbeddedFieldRow[] = [
      { kind: 'entity', id: 'ent_1', branchId: 'b1', fields: ['Kael', 'A knight.'] },
    ]

    await expect(composeRetrievalEmbedDeps(LOCAL_CONFIG, 'act_1').embedRows(rows)).resolves.toBe(
      ops,
    )

    // execRaw, not the ops batch: vec0 CREATE VIRTUAL TABLE cannot run inside the
    // atomic transaction the sync stage then applies these ops in.
    expect(embedRowsToVecOps).toHaveBeenCalledWith(LOCAL_CONFIG, rows, execRaw, {
      provider: undefined,
      abortSignal: undefined,
      actionId: 'act_1',
    })
  })

  it("hands both embeds' provider calls the provider, the caller's signal and the run's action id", async () => {
    await seedStores(storySettings({ embeddingBackend: 'provider' }, PROVIDER_MODEL, 'prov1'), [
      cachedProvider('prov1', [{ id: PROVIDER_MODEL }]),
    ])
    // The row embed creates its vec family through the raw-DDL bridge before building ops.
    vi.stubGlobal('window', { aventurasDb: { exec: async () => {} } })
    vi.mocked(embedViaProvider).mockResolvedValue({
      vectors: [new Float32Array([0.6, 0.8])],
      dim: 2,
    })
    const config: EmbedderConfig = {
      backend: 'provider',
      providerId: 'prov1',
      modelId: PROVIDER_MODEL,
      dim: 2,
      truncation: null,
    }
    const deps = composeRetrievalEmbedDeps(config, 'act_1')
    const { signal } = new AbortController()

    await deps.embedTexts(['q1'], signal)
    await deps.embedRows(
      [{ kind: 'entity', id: 'ent_1', branchId: 'b1', fields: ['Kael', 'A knight.'] }],
      signal,
    )

    const [queryCall, rowCall] = vi.mocked(embedViaProvider).mock.calls
    const [queryOpts, rowOpts] = [queryCall[3], rowCall[3]]
    expect(queryCall[0]).toEqual(expect.objectContaining({ id: 'prov1' }))
    expect(rowCall[0]).toEqual(expect.objectContaining({ id: 'prov1' }))
    expect(queryOpts?.abortSignal).toBe(signal)
    expect(rowOpts?.abortSignal).toBe(signal)
    expect(queryOpts?.actionId).toBe('act_1')
    expect(rowOpts?.actionId).toBe('act_1')
  })

  it('loads the dirty set across every vec family for the branches it is given', async () => {
    const seen: { sql: string; params: unknown[] }[] = []
    vi.stubGlobal('window', {
      aventurasDb: {
        query: async (sql: string, params: unknown[]) => {
          seen.push({ sql, params })
          return { rows: [] }
        },
      },
    })

    await expect(
      composeRetrievalEmbedDeps(LOCAL_CONFIG, 'act_1').loadStaleRows(['b1']),
    ).resolves.toEqual([])

    // One query per family, each scoped to the branch — a stub that answered []
    // without reading anything would leave `seen` empty.
    expect(seen).toHaveLength(Object.keys(VEC_FAMILIES).length)
    expect(seen.every((q) => q.params.includes('b1'))).toBe(true)
    expect(seen.every((q) => q.sql.includes('embedding_stale'))).toBe(true)
  })

  // `embedding_stale` only says a writer touched the row: without the hash split, a
  // rollback that restored the old content still costs a full re-embed.
  it('splits the dirty set against the stored hashes and clears the fresh half', async () => {
    const fresh: EmbeddedFieldRow = {
      kind: 'entity',
      id: 'ent_fresh',
      branchId: 'b1',
      fields: ['Kael', 'A knight.'],
    }
    const drifted: EmbeddedFieldRow = {
      kind: 'entity',
      id: 'ent_drifted',
      branchId: 'b1',
      fields: ['Vex', 'A rewritten sellsword.'],
    }
    const seen: { sql: string; params: unknown[] }[] = []
    vi.stubGlobal('window', {
      aventurasDb: {
        query: async (sql: string, params: unknown[]) => {
          seen.push({ sql, params })
          if (sql.includes('sqlite_master')) return { rows: [['entities_vec_384']] }
          return { rows: [['ent_fresh', sourceHash(compositeText(fresh.fields))]] }
        },
      },
    })

    const out = await composeRetrievalEmbedDeps(LOCAL_CONFIG, 'act_1').revalidateRows([
      fresh,
      drifted,
    ])

    expect(out.staleRows).toEqual([drifted])
    // clearEmbeddingStaleOp's optimistic guard, not a blind flag wipe: the params
    // carry the embedded columns the revalidation actually read.
    expect(out.freshOps.map((op) => op.params)).toEqual([['ent_fresh', 'b1', 'Kael', 'A knight.']])
    // Scoped to the config's model: a hash stored under another model belongs to
    // vectors this story's KNN never reads.
    expect(seen.at(-1)?.params).toEqual(['b1', MINILM, 'ent_fresh', 'ent_drifted'])
  })

  // The drain has no dim gate, so an unprobed provider arrives with no read dim.
  // Clearing on any family's match strands the flag — nothing re-derives it outside a swap.
  it('revalidates against nothing when the read dim is unknown', async () => {
    const UNPROBED: EmbedderConfig = {
      backend: 'provider',
      providerId: 'prov1',
      modelId: PROVIDER_MODEL,
      dim: null,
      truncation: null,
    }
    const row: EmbeddedFieldRow = {
      kind: 'entity',
      id: 'ent_1',
      branchId: 'b1',
      fields: ['Kael', 'A knight.'],
    }
    const seen: string[] = []
    vi.stubGlobal('window', {
      aventurasDb: {
        query: async (sql: string) => {
          seen.push(sql)
          // A stale 768-family row whose hash still matches — must not clear the flag.
          if (sql.includes('sqlite_master')) return { rows: [['entities_vec_768']] }
          return { rows: [['ent_1', sourceHash(compositeText(row.fields))]] }
        },
      },
    })

    const out = await composeRetrievalEmbedDeps(UNPROBED, 'act_1').revalidateRows([row])

    expect(out.staleRows).toEqual([row])
    expect(out.freshOps).toEqual([])
    // Not even the table listing: with no dim there is no family to accept from,
    // so the sqlite_master scan is skipped on every drain pass too.
    expect(seen).toEqual([])
  })

  it('reads nothing at all when the dirty set is empty', async () => {
    const seen: string[] = []
    vi.stubGlobal('window', {
      aventurasDb: {
        query: async (sql: string) => {
          seen.push(sql)
          return { rows: [] }
        },
      },
    })

    await expect(
      composeRetrievalEmbedDeps(LOCAL_CONFIG, 'act_1').revalidateRows([]),
    ).resolves.toEqual({
      staleRows: [],
      freshOps: [],
    })

    // Not even the table listing: the drain calls this on every idle pass, and
    // most of them find nothing dirty.
    expect(seen).toEqual([])
  })

  // A hash from another dim family says nothing about the family retrieval reads, and
  // embedding_stale is the only drift signal — clearing on it hides the gap for good.
  it('takes a hash only from the dim family retrieval reads', async () => {
    const seen: string[] = []
    vi.stubGlobal('window', {
      aventurasDb: {
        query: async (sql: string) => {
          seen.push(sql)
          if (sql.includes('sqlite_master'))
            return { rows: [['entities_vec_384'], ['entities_vec_768']] }
          return sql.includes('entities_vec_768')
            ? { rows: [['ent_1', sourceHash(compositeText(['Kael', 'A knight.']))]] }
            : { rows: [] }
        },
      },
    })
    const row: EmbeddedFieldRow = {
      kind: 'entity',
      id: 'ent_1',
      branchId: 'b1',
      fields: ['Kael', 'A knight.'],
    }

    const out = await composeRetrievalEmbedDeps(LOCAL_CONFIG, 'act_1').revalidateRows([row])

    expect(out.staleRows).toEqual([row])
    expect(out.freshOps).toEqual([])
    expect(seen.some((sql) => sql.includes('entities_vec_768'))).toBe(false)
  })
})

// buildDrainController wires the background embed path by hand and nothing else pins
// it: a dropped dep silently disables drain revalidation while retrieval tests stay green.
describe('buildDrainController', () => {
  it('revalidates the drain against the same model-scoped query as retrieval', async () => {
    const fresh: EmbeddedFieldRow = {
      kind: 'entity',
      id: 'ent_fresh',
      branchId: 'b1',
      fields: ['Kael', 'A knight.'],
    }
    const drifted: EmbeddedFieldRow = {
      kind: 'entity',
      id: 'ent_drifted',
      branchId: 'b1',
      fields: ['Vex', 'A rewritten sellsword.'],
    }
    const seen: { sql: string; params: unknown[] }[] = []
    vi.stubGlobal('window', {
      aventurasDb: {
        query: async (sql: string, params: unknown[]) => {
          seen.push({ sql, params })
          if (sql.includes('sqlite_master')) return { rows: [['entities_vec_384']] }
          return { rows: [['ent_fresh', sourceHash(compositeText(fresh.fields))]] }
        },
      },
    })

    buildDrainController({ db: {} as DbCtx['db'], runInTransaction: vi.fn() })
    const drainDeps = vi.mocked(createDrainController).mock.calls.at(-1)?.[0]

    const out = await drainDeps!.revalidateRows(
      { backend: 'local', modelId: MINILM, dim: 384, documentPrefix: '', queryPrefix: '' },
      [fresh, drifted],
    )

    expect(out.staleRows).toEqual([drifted])
    expect(out.freshOps.map((op) => op.params)).toEqual([['ent_fresh', 'b1', 'Kael', 'A knight.']])
    expect(seen.at(-1)?.params).toEqual(['b1', MINILM, 'ent_fresh', 'ent_drifted'])
  })
})

describe('buildDrainController — the pass listing', () => {
  const definition = storyDefinitionSchema.parse({
    mode: 'adventure',
    narration: 'first',
    genre: { label: 'Fantasy', promptBody: 'high fantasy' },
    tone: { label: 'Wry', promptBody: 'wry' },
    setting: 'A keep on a hill.',
    calendarSystemId: 'gregorian',
    worldTimeOrigin: { year: 0 },
  })

  function drainDepsOf(): DrainDeps {
    buildDrainController({ db: {} as DbCtx['db'], runInTransaction: vi.fn() })
    const deps = vi.mocked(createDrainController).mock.calls.at(-1)?.[0]
    if (deps === undefined) throw new Error('buildDrainController built no controller')
    return deps
  }

  async function openStory(settings: StorySettings, providers: ProviderInstance[] = []) {
    await seedStores(settings, providers)
    currentStoryStore.set({ storyId: 's1', branchId: 'b1', definition, settings })
  }

  it('snapshots nothing for a provider-backed story, without listing', async () => {
    await openStory(storySettings({ embeddingBackend: 'provider' }, PROVIDER_MODEL, 'prov1'), [
      cachedProvider('prov1', [{ id: PROVIDER_MODEL }]),
    ])

    await expect(drainDepsOf().snapshotInstalled('s1')).resolves.toEqual([])
    expect(listInstalledLocal).not.toHaveBeenCalled()
  })

  it('lists once for a local story, leaving out a folder being removed', async () => {
    await openStory(storySettings({ embeddingBackend: 'local' }, MINILM, null))
    expect(tryMarkLocalModelForRemoval(MINILM).ok).toBe(true)

    await expect(drainDepsOf().snapshotInstalled('s1')).resolves.toEqual([installedModel(GEMMA)])
    expect(listInstalledLocal).toHaveBeenCalledTimes(1)
  })

  it('snapshots nothing for a story that is not the open one', async () => {
    await openStory(storySettings({ embeddingBackend: 'local' }, MINILM, null))

    await expect(drainDepsOf().snapshotInstalled('s2')).resolves.toEqual([])
    expect(listInstalledLocal).not.toHaveBeenCalled()
  })

  it('resolves a pass against the listing it is handed', async () => {
    await openStory(storySettings({ embeddingBackend: 'local' }, MINILM, null))
    const deps = drainDepsOf()

    expect(deps.resolveConfig('s1', [])).toEqual({
      ok: false,
      reason: 'model-not-installed',
      modelId: MINILM,
    })
    expect(deps.resolveConfig('s1', [installedModel(MINILM)])).toMatchObject({
      ok: true,
      config: { backend: 'local', modelId: MINILM },
    })
  })

  it("reports the running pass's story through the probe", () => {
    expect(drainRunningStoryIds()).toEqual([])

    const controller = buildDrainController({ db: {} as DbCtx['db'], runInTransaction: vi.fn() })
    expect(drainRunningStoryIds()).toEqual([])

    vi.spyOn(controller, 'runningStoryId').mockReturnValue('s1')
    expect(drainRunningStoryIds()).toEqual(['s1'])
  })

  const ctx: DbCtx = { db: {} as DbCtx['db'], runInTransaction: vi.fn() }

  // A boot re-run stops the controller and builds another, as wireDrainWorker's teardown does.
  function buildBlockingController(embedded: Promise<SqlOp[]>) {
    const real = vi.mocked(createDrainController).getMockImplementation()
    if (real === undefined) throw new Error('createDrainController lost its implementation')
    const embedRows = vi.fn(() => embedded)
    vi.mocked(createDrainController).mockImplementationOnce((deps) =>
      real({
        ...deps,
        hasActiveRun: () => false,
        snapshotInstalled: async () => [],
        resolveConfig: () => ({
          ok: true,
          config: {
            backend: 'local',
            modelId: MINILM,
            dim: 384,
            documentPrefix: '',
            queryPrefix: '',
          },
        }),
        loadStaleRows: async () => [
          { kind: 'entity', id: 'e1', branchId: 'b1', fields: ['Name', 'Desc'] },
        ],
        revalidateRows: async (_config, rows) => ({ staleRows: rows, freshOps: [] }),
        embedRows,
      }),
    )
    return { controller: buildDrainController(ctx), embedRows }
  }

  it("reports a stopped controller's pass until it settles, past a newer controller", async () => {
    const embedded = Promise.withResolvers<SqlOp[]>()
    const { controller: first, embedRows } = buildBlockingController(embedded.promise)
    onTestFinished(() => embedded.resolve([]))
    first.kick('s1')
    await vi.waitFor(() => expect(embedRows).toHaveBeenCalledOnce())

    first.stop()
    const second = buildDrainController(ctx)
    onTestFinished(() => second.stop())

    expect(second.runningStoryId()).toBeNull()
    expect(drainRunningStoryIds()).toEqual(['s1'])
    embedded.resolve([])
    await vi.waitFor(() => expect(first.runningStoryId()).toBeNull())
    expect(drainRunningStoryIds()).toEqual([])
  })

  it("reports a newer controller's pass beside a stopped controller's", async () => {
    const firstEmbedded = Promise.withResolvers<SqlOp[]>()
    const { controller: first, embedRows: firstEmbeds } = buildBlockingController(
      firstEmbedded.promise,
    )
    onTestFinished(() => firstEmbedded.resolve([]))
    first.kick('s1')
    await vi.waitFor(() => expect(firstEmbeds).toHaveBeenCalledOnce())
    first.stop()

    const secondEmbedded = Promise.withResolvers<SqlOp[]>()
    const { controller: second, embedRows: secondEmbeds } = buildBlockingController(
      secondEmbedded.promise,
    )
    onTestFinished(() => {
      second.stop()
      secondEmbedded.resolve([])
    })
    second.kick('s2')
    await vi.waitFor(() => expect(secondEmbeds).toHaveBeenCalledOnce())

    expect(drainRunningStoryIds()).toEqual(['s1', 's2'])
  })

  it('stops consulting a stopped controller once its pass has settled', async () => {
    const embedded = Promise.withResolvers<SqlOp[]>()
    const { controller: first, embedRows } = buildBlockingController(embedded.promise)
    onTestFinished(() => embedded.resolve([]))
    first.kick('s1')
    await vi.waitFor(() => expect(embedRows).toHaveBeenCalledOnce())
    first.stop()
    buildDrainController(ctx).stop()
    embedded.resolve([])
    await vi.waitFor(() => expect(first.runningStoryId()).toBeNull())

    const third = buildDrainController(ctx)
    onTestFinished(() => third.stop())
    const consulted = vi.spyOn(first, 'runningStoryId')

    expect(drainRunningStoryIds()).toEqual([])
    expect(consulted).not.toHaveBeenCalled()
  })
})

// Boot wires this through configureClassifierEmbedder, so the classifier's own
// tests inject a stub and never reach the composition here: a dropped intent or
// provider degrades reconciliation silently rather than failing anything.
describe('embedClassifierDescriptions', () => {
  const signal = new AbortController().signal
  const definition = storyDefinitionSchema.parse({
    mode: 'adventure',
    narration: 'first',
    genre: { label: 'Fantasy', promptBody: 'high fantasy' },
    tone: { label: 'Wry', promptBody: 'wry' },
    setting: 'A keep on a hill.',
    calendarSystemId: 'gregorian',
    worldTimeOrigin: { year: 0 },
  })

  async function openLocalStory(): Promise<void> {
    const settings = storySettings({ embeddingBackend: 'local' }, MINILM, null)
    await seedStores(settings)
    currentStoryStore.set({ storyId: 's1', branchId: 'b1', definition, settings })
  }

  it('embeds at document intent and returns the embedder result verbatim', async () => {
    await openLocalStory()
    const result = { vectors: [new Float32Array([0.5])], dim: 384, truncated: [] }
    vi.mocked(embedTexts).mockResolvedValue(result)

    await expect(embedClassifierDescriptions(['a knight', 'a sellsword'], signal)).resolves.toBe(
      result,
    )

    // 'document', against composeRetrievalEmbedDeps' 'query': these descriptions
    // are stored-row material, and the query prefix would put them in the wrong
    // space for every similarity the reconciler draws.
    expect(embedTexts).toHaveBeenCalledWith(
      expect.objectContaining({ backend: 'local', modelId: MINILM }),
      ['a knight', 'a sellsword'],
      'document',
      { provider: undefined, abortSignal: signal },
    )
  })

  it("warns under the run's id when the model cut a description", async () => {
    await openLocalStory()
    const warn = vi.spyOn(logger, 'warn').mockImplementation(() => {})
    vi.mocked(embedTexts).mockResolvedValue({ vectors: [], dim: 384, truncated: [0, 2] })

    await embedClassifierDescriptions(['new', 'a knight', 'a sellsword'], signal, 'act_1')

    expect(warn.mock.calls).toEqual([
      [
        'embedder.input_truncated',
        { modelId: MINILM, count: 2, intent: 'document', texts: [0, 2] },
        { actionId: 'act_1' },
      ],
    ])
  })

  it.each<[string, number[] | null | undefined]>([
    ['cut none', []],
    ['cannot tell', null],
    // An older main leaves the field out of its reply.
    ['says nothing', undefined],
  ])('warns of no cut when the backend %s', async (_label, truncated) => {
    await openLocalStory()
    const warn = vi.spyOn(logger, 'warn').mockImplementation(() => {})
    vi.mocked(embedTexts).mockResolvedValue({
      vectors: [],
      dim: 384,
      truncated: truncated as number[] | null,
    })

    await embedClassifierDescriptions(['new', 'a knight'], signal, 'act_1')

    expect(embedTexts).toHaveBeenCalledOnce()
    expect(warn).not.toHaveBeenCalled()
  })

  it("hands the caller's signal to the embed, so a cancel ends it", async () => {
    await openLocalStory()
    vi.mocked(embedTexts).mockResolvedValue({ vectors: [], dim: 384, truncated: [] })
    const { signal } = new AbortController()

    await embedClassifierDescriptions(['a knight'], signal)

    expect(vi.mocked(embedTexts).mock.lastCall?.[3]?.abortSignal).toBe(signal)
  })

  it('resolves the provider instance a provider-backed config is served by', async () => {
    const settings = storySettings({ embeddingBackend: 'provider' }, PROVIDER_MODEL, 'prov1')
    await seedStores(settings, [cachedProvider('prov1', [{ id: PROVIDER_MODEL }])])
    currentStoryStore.set({ storyId: 's1', branchId: 'b1', definition, settings })
    vi.mocked(embedTexts).mockResolvedValue({ vectors: [], dim: 1536, truncated: [] })

    await embedClassifierDescriptions(['a knight'], signal)

    // Positive control against the `undefined` above: a dropped providerFor()
    // would send a provider embed with no instance to call.
    expect(embedTexts).toHaveBeenCalledWith(
      expect.objectContaining({ backend: 'provider', providerId: 'prov1' }),
      ['a knight'],
      'document',
      { provider: expect.objectContaining({ id: 'prov1' }), abortSignal: signal },
    )
  })

  it.each<[string, string | undefined]>([
    ["with the run's action id", 'act_1'],
    ['with none outside a run', undefined],
  ])('reaches the provider call %s', async (_name, actionId) => {
    const settings = storySettings({ embeddingBackend: 'provider' }, PROVIDER_MODEL, 'prov1')
    await seedStores(settings, [cachedProvider('prov1', [{ id: PROVIDER_MODEL }])])
    currentStoryStore.set({ storyId: 's1', branchId: 'b1', definition, settings })
    vi.mocked(embedViaProvider).mockResolvedValue({
      vectors: [new Float32Array([0.6, 0.8])],
      dim: 2,
    })

    await embedClassifierDescriptions(['a knight'], signal, actionId)

    expect(embedViaProvider).toHaveBeenCalledOnce()
    expect(vi.mocked(embedViaProvider).mock.lastCall?.[3]?.actionId).toBe(actionId)
  })

  it('yields no vectors when no story is open, rather than throwing', async () => {
    await expect(embedClassifierDescriptions(['a knight'], signal)).resolves.toEqual({
      vectors: [],
      dim: 0,
    })
    expect(embedTexts).not.toHaveBeenCalled()
  })

  it('yields no vectors while a swap owns the story', async () => {
    const settings = {
      ...storySettings({ embeddingBackend: 'local' }, MINILM, null),
      embedding_swap_target: MINILM,
    }
    await seedStores(settings)
    currentStoryStore.set({ storyId: 's1', branchId: 'b1', definition, settings })

    await expect(embedClassifierDescriptions(['a knight'], signal)).resolves.toEqual({
      vectors: [],
      dim: 0,
    })
    // Not merely empty output: embedding under the model a swap is replacing
    // would land these vectors in a space the re-embedded rows never share.
    expect(embedTexts).not.toHaveBeenCalled()
    expect(listInstalledLocal).not.toHaveBeenCalled()
  })

  it("yields no vectors when the story's model is not installed", async () => {
    await openLocalStory()
    vi.mocked(listInstalledLocal).mockResolvedValue([])

    await expect(embedClassifierDescriptions(['a knight'], signal)).resolves.toEqual({
      vectors: [],
      dim: 0,
    })
    expect(embedTexts).not.toHaveBeenCalled()
  })

  // The reconciler catches it and logs a failed embed; nothing reads it as "not installed".
  it('lets a failed read of the installed models reach the caller', async () => {
    await openLocalStory()
    vi.mocked(listInstalledLocal).mockRejectedValue(new Error('ipc down'))

    await expect(embedClassifierDescriptions(['a knight'], signal)).rejects.toThrow('ipc down')
  })

  it('yields no vectors for a swap admitted while the listing was read', async () => {
    await openLocalStory()
    let releaseListing: () => void = () => {}
    const listingGate = new Promise<void>((resolve) => {
      releaseListing = resolve
    })
    vi.mocked(listInstalledLocal).mockImplementation(async () => {
      await listingGate
      return [installedModel(MINILM)]
    })
    let releaseSwap: () => void = () => {}
    const swapGate = new Promise<void>((resolve) => {
      releaseSwap = resolve
    })

    const pending = embedClassifierDescriptions(['a knight'], signal)
    const held = runExclusive('s1', () => swapGate)
    releaseListing()

    await expect(pending).resolves.toEqual({ vectors: [], dim: 0 })
    expect(embedTexts).not.toHaveBeenCalled()
    releaseSwap()
    await held
  })
})
