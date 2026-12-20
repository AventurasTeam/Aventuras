import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import {
  APP_SETTINGS_DEFAULTS,
  APP_SETTINGS_SINGLETON_ID,
  appSettings,
  buildStorySettings,
  storyDefinitionSchema,
  type DbCtx,
  type StorySettings,
} from '@/lib/db'
import { createTestDb } from '@/lib/db/__tests__/test-db'
import {
  __resetRemovalMarksForTest,
  EmbedderInitError,
  embedLocal,
  isLocalModelRemovalMarked,
  resolveEmbedderConfigLive,
  withLocalModelHold,
  type EmbedderAppDefaults,
} from '@/lib/embedder'
import {
  appSettingsStore,
  currentStoryStore,
  embedderSwapStore,
  generationStore,
  installedModelsStore,
  rehydrateAppSettings,
  rehydrateStories,
  storiesStore,
  type RunState,
} from '@/lib/stores'
import type { EmbedderBridge, EmbedderInstalledFolder } from '@/types/embedder-bridge'

import {
  relabelStory,
  resumeStorySwap,
  setDrainRunningProbe,
  startStorySwap,
  storyIdsWithAdmittedLocalTarget,
  withTurnAdmission,
} from './app-deps'
import { relabelModel, resumeSwap, startSwap } from './engine'
import { refreshInstalledModels } from './installed-models'
import {
  listLocalModelUsers,
  removeLocalModel,
  type LocalModelActivity,
  type RemoveLocalModelResult,
} from './remove-local-model'

// The staging entry points stand in for a swap held between two batches; the rest of the engine
// (cancelSwap) stays real.
vi.mock('./engine', async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>()
  return { ...actual, startSwap: vi.fn(), resumeSwap: vi.fn(), relabelModel: vi.fn() }
})

const MINILM = 'Xenova/all-MiniLM-L6-v2'
// A damaged curated row's id: derived from its lowercase folder name.
const MINILM_DERIVED = 'xenova/all-minilm-l6-v2'
const GEMMA = 'onnx-community/embeddinggemma-300m-ONNX'

const TITLES = {
  s1: 'The Long Night',
  s2: 'Ash and Ember',
  s3: 'Quiet Harbour',
  s4: 'Far Shore',
} as const
type StoryId = keyof typeof TITLES

const DEFINITION = storyDefinitionSchema.parse({
  mode: 'adventure',
  narration: 'first',
  genre: { label: 'Fantasy', promptBody: 'high fantasy' },
  tone: { label: 'Wry', promptBody: 'wry' },
  setting: 'A keep on a hill.',
  calendarSystemId: 'gregorian',
  worldTimeOrigin: { year: 0 },
})

const NO_APP_DEFAULT: EmbedderAppDefaults = {
  embeddingModelId: null,
  embeddingProviderId: null,
  defaultStorySettings: {},
}

// A curated install written before the full manifest: the listing backfills it from the catalog.
const MINILM_ON_DISK: EmbedderInstalledFolder = {
  id: MINILM,
  dirName: 'xenova--all-minilm-l6-v2',
  sizeBytes: 23_685_047,
  fileNames: [
    '.attestation',
    'LICENSE.txt',
    'config.json',
    'meta.json',
    'model.onnx',
    'tokenizer.json',
    'tokenizer_config.json',
  ],
  meta: { ok: true, value: { id: MINILM, installedAt: 1_700_000_000_000 } },
  runtime: null,
  lastTest: null,
}

let onDisk: EmbedderInstalledFolder[] = []

function stubBridge(
  removeInstalled: EmbedderBridge['removeInstalled'] = async () => {
    onDisk = []
    return { ok: true }
  },
) {
  const bridge = {
    listInstalled: vi.fn<EmbedderBridge['listInstalled']>(async () => onDisk),
    removeInstalled: vi.fn<EmbedderBridge['removeInstalled']>(removeInstalled),
    embed: vi.fn<EmbedderBridge['embed']>(async () => ({
      ok: true,
      vectors: [[1, 0]],
      dim: 2,
      truncated: [],
    })),
    cancelEmbed: vi.fn<EmbedderBridge['cancelEmbed']>(async () => {}),
  }
  vi.stubGlobal('window', { aventurasEmbedder: bridge })
  return bridge
}

function settingsOn(
  backend: 'local' | 'provider',
  modelId: string,
  marker: Partial<StorySettings> = {},
): StorySettings {
  return {
    ...buildStorySettings('adventure', {
      defaultStorySettings: { embeddingBackend: backend },
      embeddingModelId: modelId,
      embeddingProviderId: backend === 'provider' ? 'prov1' : null,
      defaultSuggestionCategories: APP_SETTINGS_DEFAULTS.defaultSuggestionCategories,
    }),
    ...marker,
  }
}

async function seed(): Promise<
  DbCtx & { sqlite: Awaited<ReturnType<typeof createTestDb>>['sqlite'] }
> {
  const { db, sqlite, runInTransaction } = await createTestDb()
  await db.insert(appSettings).values({
    id: APP_SETTINGS_SINGLETON_ID,
    ...APP_SETTINGS_DEFAULTS,
    providers: [],
  })
  await rehydrateAppSettings(db)
  const story = sqlite.prepare(
    'INSERT INTO stories (id, title, settings, created_at, updated_at, last_opened_at, status) VALUES (?,?,?,?,?,?,?)',
  )
  // s2: Gemma with a marker towards MiniLM, never opened but touched last, so most recent by
  // COALESCE(last_opened_at, updated_at). Archived stories are users too.
  story.run(
    's1',
    TITLES.s1,
    JSON.stringify(settingsOn('local', MINILM)),
    1000,
    1000,
    3000,
    'active',
  )
  story.run(
    's2',
    TITLES.s2,
    JSON.stringify(settingsOn('local', GEMMA, { embedding_swap_target: MINILM })),
    1000,
    5000,
    null,
    'archived',
  )
  story.run('s3', TITLES.s3, JSON.stringify(settingsOn('local', GEMMA)), 1000, 1000, 2000, 'active')
  // A provider-backed story whose model id matches the local one is not a user of the local model.
  story.run(
    's4',
    TITLES.s4,
    JSON.stringify(settingsOn('provider', MINILM)),
    1000,
    1000,
    1000,
    'active',
  )
  const branch = sqlite.prepare(
    'INSERT INTO branches (id, story_id, name, created_at) VALUES (?,?,?,?)',
  )
  for (const [id, storyId] of [
    ['b1', 's1'],
    ['b1-alt', 's1'],
    ['b2', 's2'],
    ['b3', 's3'],
    ['b4', 's4'],
  ])
    branch.run(id, storyId, 'main', 1000)
  await rehydrateStories(db)
  return { db, runInTransaction, sqlite }
}

function run(storyId: string | null, branchId: string): RunState {
  return {
    runId: `run-${branchId}`,
    kind: 'per-turn',
    gateBehavior: 'hard-gate',
    interruptible: null,
    beforeTurn: false,
    actionId: `action-${branchId}`,
    storyId,
    branchId,
    abortController: new AbortController(),
    currentPhase: 'narrative',
    intermediates: {},
    terminal: Promise.resolve(),
    resolveTerminal: () => {},
  }
}

function deferred<T = void>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>((r) => {
    resolve = r
  })
  return { promise, resolve }
}

/** The ctx with every read held until `gate` opens, so events land while the remove reads. */
function holdingReads(ctx: DbCtx, gate: Promise<void>): DbCtx {
  const hold = <T extends object>(target: T): T =>
    new Proxy(target, {
      get(obj, prop) {
        const value: unknown = Reflect.get(obj, prop, obj)
        if (typeof value !== 'function') return value
        if (prop === 'then') {
          return (...args: unknown[]) => gate.then(() => Reflect.apply(value, obj, args))
        }
        return (...args: unknown[]) => {
          const result: unknown = Reflect.apply(value, obj, args)
          return typeof result === 'object' && result !== null ? hold(result) : result
        }
      },
    })
  return { ...ctx, db: hold(ctx.db) }
}

type Busy = [StoryId, LocalModelActivity]

function refusedBy(first: Busy, ...rest: Busy[]): RemoveLocalModelResult {
  const user = ([storyId, activity]: Busy) => ({ storyId, title: TITLES[storyId], activity })
  return {
    status: 'refused',
    refusal: { kind: 'stories', stories: [user(first), ...rest.map(user)] },
  }
}

const REFUSED_HELD: RemoveLocalModelResult = { status: 'refused', refusal: { kind: 'held' } }

beforeEach(() => {
  onDisk = [MINILM_ON_DISK]
})

afterEach(() => {
  vi.resetAllMocks()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  setDrainRunningProbe(null)
  __resetRemovalMarksForTest()
  generationStore.__reset()
  storiesStore.__reset()
  currentStoryStore.__reset()
  embedderSwapStore.__reset()
  installedModelsStore.__reset()
  appSettingsStore.__reset()
})

describe('listLocalModelUsers', () => {
  it('lists the stories that select the model or whose stored marker targets it, most recent first', async () => {
    const ctx = await seed()

    await expect(listLocalModelUsers(MINILM, ctx)).resolves.toEqual([
      { storyId: 's2', title: TITLES.s2 },
      { storyId: 's1', title: TITLES.s1 },
    ])
  })

  it("finds the same stories by a damaged folder's lowercase id", async () => {
    const ctx = await seed()

    await expect(listLocalModelUsers(MINILM_DERIVED, ctx)).resolves.toEqual([
      { storyId: 's2', title: TITLES.s2 },
      { storyId: 's1', title: TITLES.s1 },
    ])
  })

  it('reads a story whose settings are not JSON as no user, without failing the read', async () => {
    const ctx = await seed()
    const story = ctx.sqlite.prepare(
      "INSERT INTO stories (id, title, settings, created_at, updated_at, status) VALUES (?,?,?,?,?,'active')",
    )
    story.run('s5', 'Broken', '{ not json', 1000, 9000)
    story.run('s6', 'Unset', null, 1000, 9000)

    await expect(listLocalModelUsers(MINILM, ctx)).resolves.toEqual([
      { storyId: 's2', title: TITLES.s2 },
      { storyId: 's1', title: TITLES.s1 },
    ])
  })

  // The settings repair keeps such a story's backend and model id, putting it back on the model.
  it('reads a story whose settings fail their schema elsewhere by the model they name', async () => {
    const ctx = await seed()
    ctx.sqlite
      .prepare(
        "INSERT INTO stories (id, title, settings, created_at, updated_at, status) VALUES (?,?,?,?,?,'active')",
      )
      .run(
        's5',
        'Bad Cadence',
        JSON.stringify({ ...settingsOn('local', MINILM), classifierCadence: 'many' }),
        1000,
        9000,
      )

    await expect(listLocalModelUsers(MINILM, ctx)).resolves.toEqual([
      { storyId: 's5', title: 'Bad Cadence' },
      { storyId: 's2', title: TITLES.s2 },
      { storyId: 's1', title: TITLES.s1 },
    ])
  })

  // The repair drops the swap markers, so it never lands such a story on the marker's target.
  it("reads no user from a schema-failing story's swap marker towards the model", async () => {
    const ctx = await seed()
    ctx.sqlite
      .prepare(
        "INSERT INTO stories (id, title, settings, created_at, updated_at, status) VALUES (?,?,?,?,?,'active')",
      )
      .run(
        's5',
        'Bad Cadence',
        JSON.stringify({
          ...settingsOn('local', GEMMA, { embedding_swap_target: MINILM }),
          classifierCadence: 'many',
        }),
        1000,
        9000,
      )

    await expect(listLocalModelUsers(MINILM, ctx)).resolves.toEqual([
      { storyId: 's2', title: TITLES.s2 },
      { storyId: 's1', title: TITLES.s1 },
    ])
  })

  it("reads no user from a schema-failing story on a provider naming the model's id", async () => {
    const ctx = await seed()
    ctx.sqlite
      .prepare(
        "INSERT INTO stories (id, title, settings, created_at, updated_at, status) VALUES (?,?,?,?,?,'active')",
      )
      .run(
        's5',
        'Bad Cadence',
        JSON.stringify({ ...settingsOn('provider', MINILM), classifierCadence: 'many' }),
        1000,
        9000,
      )

    await expect(listLocalModelUsers(MINILM, ctx)).resolves.toEqual([
      { storyId: 's2', title: TITLES.s2 },
      { storyId: 's1', title: TITLES.s1 },
    ])
  })

  it('leaves out a draft, even one whose settings select the model', async () => {
    const ctx = await seed()
    ctx.sqlite
      .prepare(
        "INSERT INTO stories (id, title, settings, created_at, updated_at, status) VALUES (?,?,?,?,?,'draft')",
      )
      .run('s7', 'Unfinished', JSON.stringify(settingsOn('local', MINILM)), 1000, 9000)

    await expect(listLocalModelUsers(MINILM, ctx)).resolves.toEqual([
      { storyId: 's2', title: TITLES.s2 },
      { storyId: 's1', title: TITLES.s1 },
    ])
  })
})

describe('removeLocalModel', () => {
  it('removes a model stories use while nothing runs on them, a stored marker included', async () => {
    const ctx = await seed()
    const bridge = stubBridge()

    await expect(removeLocalModel(MINILM, ctx)).resolves.toEqual({ status: 'removed' })

    expect(bridge.removeInstalled).toHaveBeenCalledWith({ modelId: MINILM })
    expect(installedModelsStore.getState()).toEqual({ status: 'ready', models: [] })
  })

  it('ignores runs on stories that use another model, or the same id through a provider', async () => {
    const ctx = await seed()
    const bridge = stubBridge()
    generationStore.startRun(run('s3', 'b3'))
    generationStore.startRun(run('s4', 'b4'))

    await expect(removeLocalModel(MINILM, ctx)).resolves.toEqual({ status: 'removed' })
    expect(bridge.removeInstalled).toHaveBeenCalledOnce()
  })

  it('refuses while a run is registered on a story that selects it', async () => {
    const ctx = await seed()
    const bridge = stubBridge()
    generationStore.startRun(run('s1', 'b1'))

    await expect(removeLocalModel(MINILM, ctx)).resolves.toEqual(refusedBy(['s1', 'generating']))
    expect(bridge.removeInstalled).not.toHaveBeenCalled()
    expect(isLocalModelRemovalMarked(MINILM)).toBe(false)
  })

  it('refuses while a turn is pending on one of its branches', async () => {
    const ctx = await seed()
    const bridge = stubBridge()
    const turn = deferred()
    const pending = generationStore.bracketPendingTurn('b1-alt', () => turn.promise)
    try {
      await expect(removeLocalModel(MINILM, ctx)).resolves.toEqual(refusedBy(['s1', 'generating']))
      expect(bridge.removeInstalled).not.toHaveBeenCalled()
    } finally {
      turn.resolve()
      await pending
    }
  })

  it("refuses while a turn holds the story's admission", async () => {
    const ctx = await seed()
    const bridge = stubBridge()
    const turn = deferred()
    const admitted = withTurnAdmission('s1', () => turn.promise)
    try {
      await expect(removeLocalModel(MINILM, ctx)).resolves.toEqual(refusedBy(['s1', 'generating']))
      expect(bridge.removeInstalled).not.toHaveBeenCalled()
    } finally {
      turn.resolve()
      await admitted
    }
  })

  it('refuses while a swap engine operation runs on a story whose stored marker targets it', async () => {
    const ctx = await seed()
    const bridge = stubBridge()
    const reached = deferred()
    const release = deferred()
    vi.mocked(resumeSwap).mockImplementation(async () => {
      reached.resolve()
      await release.promise
      return 'completed'
    })
    const resume = resumeStorySwap('s2', ctx)
    await reached.promise
    try {
      await expect(removeLocalModel(MINILM, ctx)).resolves.toEqual(refusedBy(['s2', 're-indexing']))
      expect(bridge.removeInstalled).not.toHaveBeenCalled()
    } finally {
      release.resolve()
      await resume
    }
  })

  it('refuses while a drain pass runs for a story on it', async () => {
    const ctx = await seed()
    const bridge = stubBridge()
    setDrainRunningProbe(() => ['s1'])

    await expect(removeLocalModel(MINILM, ctx)).resolves.toEqual(
      refusedBy(['s1', 'updating-memory']),
    )
    expect(bridge.removeInstalled).not.toHaveBeenCalled()
  })

  it("refuses for a story on it while another story's drain pass is reported ahead of it", async () => {
    const ctx = await seed()
    const bridge = stubBridge()
    setDrainRunningProbe(() => ['s3', 's1'])

    await expect(removeLocalModel(MINILM, ctx)).resolves.toEqual(
      refusedBy(['s1', 'updating-memory']),
    )
    expect(bridge.removeInstalled).not.toHaveBeenCalled()
  })

  it('refuses while a swap towards it runs on a story whose settings name another model, between two batches', async () => {
    const ctx = await seed()
    const bridge = stubBridge()
    const reached = deferred()
    const release = deferred()
    vi.mocked(startSwap).mockImplementation(async (deps) => {
      deps.onProgress(1, 2)
      reached.resolve()
      await release.promise
      deps.onProgress(2, 2)
      return 'completed'
    })
    const swap = startStorySwap('s3', { modelId: MINILM, backend: 'local' }, ctx)
    await reached.promise
    try {
      await expect(removeLocalModel(MINILM, ctx)).resolves.toEqual(refusedBy(['s3', 're-indexing']))
      expect(bridge.removeInstalled).not.toHaveBeenCalled()
    } finally {
      release.resolve()
      await swap
    }
  })

  it('refuses while a relabel towards it runs on a story using another model', async () => {
    const ctx = await seed()
    const bridge = stubBridge()
    const reached = deferred()
    const release = deferred()
    vi.mocked(relabelModel).mockImplementation(async () => {
      reached.resolve()
      await release.promise
      return 'completed'
    })
    const relabel = relabelStory('s3', { modelId: MINILM, backend: 'local' }, ctx)
    await reached.promise
    try {
      await expect(removeLocalModel(MINILM, ctx)).resolves.toEqual(refusedBy(['s3', 're-indexing']))
      expect(bridge.removeInstalled).not.toHaveBeenCalled()
    } finally {
      release.resolve()
      await relabel
    }
  })

  it('refuses with the test message while a local embed on it runs (Test embedder)', async () => {
    const ctx = await seed()
    const bridge = stubBridge()
    const embedding = deferred()
    bridge.embed.mockImplementation(async () => {
      await embedding.promise
      return { ok: true, vectors: [[1, 0]], dim: 2, truncated: [] }
    })
    const call = embedLocal(MINILM, ['probe'])
    try {
      await expect(removeLocalModel(MINILM, ctx)).resolves.toEqual(REFUSED_HELD)
      expect(bridge.removeInstalled).not.toHaveBeenCalled()
    } finally {
      embedding.resolve()
      await call
    }
  })

  it("refuses with the test message while a hold with no story is open, by the damaged folder's id too", async () => {
    const ctx = await seed()
    const bridge = stubBridge()
    const release = deferred()
    const held = withLocalModelHold(MINILM, () => release.promise)
    try {
      await expect(removeLocalModel(MINILM_DERIVED, ctx)).resolves.toEqual(REFUSED_HELD)
      expect(bridge.removeInstalled).not.toHaveBeenCalled()
    } finally {
      release.resolve()
      await held
    }
  })

  it('names every busy story with what it runs, most recent first', async () => {
    const ctx = await seed()
    stubBridge()
    const reached = deferred()
    const release = deferred()
    vi.mocked(resumeSwap).mockImplementation(async () => {
      reached.resolve()
      await release.promise
      return 'completed'
    })
    // The resume first: a registered hard-gate run refuses a user embedder action.
    const resume = resumeStorySwap('s2', ctx)
    await reached.promise
    generationStore.startRun(run('s1', 'b1'))
    try {
      await expect(removeLocalModel(MINILM, ctx)).resolves.toEqual(
        refusedBy(['s2', 're-indexing'], ['s1', 'generating']),
      )
    } finally {
      release.resolve()
      await resume
    }
  })

  it('orders a story found by its admitted target among the rest by recency', async () => {
    const ctx = await seed()
    stubBridge()
    ctx.sqlite.prepare('UPDATE stories SET last_opened_at = 9000 WHERE id = ?').run('s3')
    const reached = deferred()
    const release = deferred()
    vi.mocked(startSwap).mockImplementation(async () => {
      reached.resolve()
      await release.promise
      return 'completed'
    })
    const swap = startStorySwap('s3', { modelId: MINILM, backend: 'local' }, ctx)
    await reached.promise
    generationStore.startRun(run('s1', 'b1'))
    try {
      await expect(removeLocalModel(MINILM, ctx)).resolves.toEqual(
        refusedBy(['s3', 're-indexing'], ['s1', 'generating']),
      )
    } finally {
      release.resolve()
      await swap
    }
  })

  it("finds a mixed-case story through a damaged folder's lowercase id", async () => {
    const ctx = await seed()
    const bridge = stubBridge()
    generationStore.startRun(run('s1', 'b1'))

    await expect(removeLocalModel(MINILM_DERIVED, ctx)).resolves.toEqual(
      refusedBy(['s1', 'generating']),
    )
    expect(bridge.removeInstalled).not.toHaveBeenCalled()
  })

  it('counts the open story on the branch it is on, which the database read never saw', async () => {
    const ctx = await seed()
    stubBridge()
    currentStoryStore.set({
      storyId: 's1',
      branchId: 'b1-new',
      definition: DEFINITION,
      settings: settingsOn('local', MINILM),
    })
    const turn = deferred()
    const pending = generationStore.bracketPendingTurn('b1-new', () => turn.promise)
    try {
      await expect(removeLocalModel(MINILM, ctx)).resolves.toEqual(refusedBy(['s1', 'generating']))
    } finally {
      turn.resolve()
      await pending
    }
  })

  it('counts the open story by the settings it holds, when its database row names another model', async () => {
    const ctx = await seed()
    const bridge = stubBridge()
    currentStoryStore.set({
      storyId: 's3',
      branchId: 'b3',
      definition: DEFINITION,
      settings: settingsOn('local', MINILM),
    })
    generationStore.startRun(run('s3', 'b3'))

    await expect(removeLocalModel(MINILM, ctx)).resolves.toEqual(refusedBy(['s3', 'generating']))
    expect(bridge.removeInstalled).not.toHaveBeenCalled()
  })

  it('counts a story opened on a new branch while the remove reads the database', async () => {
    const ctx = await seed()
    const bridge = stubBridge()
    const reading = deferred()
    const removal = removeLocalModel(MINILM, holdingReads(ctx, reading.promise))

    currentStoryStore.set({
      storyId: 's1',
      branchId: 'b1-new',
      definition: DEFINITION,
      settings: settingsOn('local', MINILM),
    })
    const turn = deferred()
    const pending = generationStore.bracketPendingTurn('b1-new', () => turn.promise)
    reading.resolve()
    try {
      await expect(removal).resolves.toEqual(refusedBy(['s1', 'generating']))
      expect(bridge.removeInstalled).not.toHaveBeenCalled()
    } finally {
      turn.resolve()
      await pending
    }
  })

  it('refuses for a swap towards it admitted while the remove reads the database', async () => {
    const ctx = await seed()
    const bridge = stubBridge()
    const reading = deferred()
    const reached = deferred()
    const release = deferred()
    vi.mocked(startSwap).mockImplementation(async () => {
      reached.resolve()
      await release.promise
      return 'completed'
    })
    const removal = removeLocalModel(MINILM, holdingReads(ctx, reading.promise))

    const swap = startStorySwap('s3', { modelId: MINILM, backend: 'local' }, ctx)
    await reached.promise
    reading.resolve()
    try {
      await expect(removal).resolves.toEqual(refusedBy(['s3', 're-indexing']))
      expect(bridge.removeInstalled).not.toHaveBeenCalled()
    } finally {
      release.resolve()
      await swap
    }
  })

  it('sets the mark before the delete starts and clears it after', async () => {
    const ctx = await seed()
    const markedDuringDelete: boolean[] = []
    stubBridge(async () => {
      markedDuringDelete.push(isLocalModelRemovalMarked(MINILM))
      onDisk = []
      return { ok: true }
    })

    await expect(removeLocalModel(MINILM, ctx)).resolves.toEqual({ status: 'removed' })

    expect(markedDuringDelete).toEqual([true])
    expect(isLocalModelRemovalMarked(MINILM)).toBe(false)
  })

  it('reads the model as not installed and refuses its embeds while the delete is pending', async () => {
    const ctx = await seed()
    const deleting = deferred()
    const bridge = stubBridge(async () => {
      await deleting.promise
      onDisk = []
      return { ok: true }
    })
    const onModel = storiesStore.getStories().rows.find((row) => row.id === 's1')?.settings ?? null
    // Controls: before the remove, the story resolves and an embed reaches the bridge.
    await expect(resolveEmbedderConfigLive(onModel, NO_APP_DEFAULT, {})).resolves.toMatchObject({
      ok: true,
    })
    await embedLocal(MINILM, ['warm'])
    expect(bridge.embed).toHaveBeenCalledOnce()

    const removal = removeLocalModel(MINILM, ctx)
    await vi.waitFor(() => expect(bridge.removeInstalled).toHaveBeenCalledOnce())
    try {
      await expect(resolveEmbedderConfigLive(onModel, NO_APP_DEFAULT, {})).resolves.toEqual({
        ok: false,
        reason: 'model-not-installed',
        modelId: MINILM,
      })
      await expect(embedLocal(MINILM, ['query'])).rejects.toBeInstanceOf(EmbedderInitError)
      expect(bridge.embed).toHaveBeenCalledOnce()
    } finally {
      deleting.resolve()
    }
    await expect(removal).resolves.toEqual({ status: 'removed' })
  })

  it("refuses a second remove while the first runs, keeps the first's mark, and deletes once", async () => {
    const ctx = await seed()
    const deleting = deferred()
    const bridge = stubBridge(async () => {
      await deleting.promise
      onDisk = []
      return { ok: true }
    })
    const first = removeLocalModel(MINILM, ctx)
    await vi.waitFor(() => expect(bridge.removeInstalled).toHaveBeenCalledOnce())
    try {
      await expect(removeLocalModel(MINILM, ctx)).resolves.toEqual(REFUSED_HELD)
      expect(isLocalModelRemovalMarked(MINILM)).toBe(true)
      await expect(embedLocal(MINILM, ['query'])).rejects.toBeInstanceOf(EmbedderInitError)
      expect(bridge.embed).not.toHaveBeenCalled()
    } finally {
      deleting.resolve()
    }

    await expect(first).resolves.toEqual({ status: 'removed' })
    expect(bridge.removeInstalled).toHaveBeenCalledOnce()
    expect(isLocalModelRemovalMarked(MINILM)).toBe(false)
  })

  it('clears the mark, lists the folder again and returns the failure when the delete fails', async () => {
    const ctx = await seed()
    const bridge = stubBridge(async () => ({ ok: false, message: 'EBUSY: resource busy' }))

    await expect(removeLocalModel(MINILM, ctx)).resolves.toEqual({
      status: 'failed',
      message: 'EBUSY: resource busy',
    })

    expect(isLocalModelRemovalMarked(MINILM)).toBe(false)
    expect(Math.max(...bridge.listInstalled.mock.invocationCallOrder)).toBeGreaterThan(
      bridge.removeInstalled.mock.invocationCallOrder[0],
    )
    // Refreshed after the release: a refresh under the mark would have dropped the folder.
    expect(installedModelsStore.getState()).toMatchObject({
      status: 'ready',
      models: [expect.objectContaining({ id: MINILM })],
    })
  })

  it('lists afresh after the delete instead of joining a mount scan begun before it', async () => {
    const ctx = await seed()
    const bridge = stubBridge()
    const beforeDelete = deferred<EmbedderInstalledFolder[]>()
    bridge.listInstalled.mockImplementationOnce(() => beforeDelete.promise)
    const mount = refreshInstalledModels(undefined, { coalesce: true })

    const removal = removeLocalModel(MINILM, ctx)
    // The mark clears in the same step that starts the remove's refresh.
    await vi.waitFor(() => {
      expect(bridge.removeInstalled).toHaveBeenCalledOnce()
      expect(isLocalModelRemovalMarked(MINILM)).toBe(false)
    })
    beforeDelete.resolve([MINILM_ON_DISK])
    await mount

    await expect(removal).resolves.toEqual({ status: 'removed' })
    expect(installedModelsStore.getState()).toEqual({ status: 'ready', models: [] })
  })

  // A renderer reload drops the renderer's holds while a call of main's still runs on the folder.
  it('refuses as held when main finds the folder busy, with the mark cleared', async () => {
    const ctx = await seed()
    const bridge = stubBridge(async () => ({ ok: false, reason: 'busy' }))

    await expect(removeLocalModel(MINILM, ctx)).resolves.toEqual(REFUSED_HELD)

    expect(bridge.removeInstalled).toHaveBeenCalledOnce()
    expect(isLocalModelRemovalMarked(MINILM)).toBe(false)
    expect(installedModelsStore.getState()).toMatchObject({
      status: 'ready',
      models: [expect.objectContaining({ id: MINILM })],
    })
  })

  it('returns a delete that throws as a failure, with the mark cleared', async () => {
    const ctx = await seed()
    stubBridge(async () => {
      throw new Error('IPC channel closed')
    })

    await expect(removeLocalModel(MINILM, ctx)).resolves.toEqual({
      status: 'failed',
      message: 'IPC channel closed',
    })
    expect(isLocalModelRemovalMarked(MINILM)).toBe(false)
  })
})

describe('admission targets', () => {
  it("records a local start's target from admission until it settles", async () => {
    const ctx = await seed()
    stubBridge()
    const release = deferred()
    vi.mocked(startSwap).mockImplementation(async () => {
      await release.promise
      return 'completed'
    })

    const swap = startStorySwap('s3', { modelId: MINILM, backend: 'local' }, ctx)

    expect(storyIdsWithAdmittedLocalTarget(MINILM_DERIVED)).toEqual(['s3'])
    release.resolve()
    await swap
    expect(storyIdsWithAdmittedLocalTarget(MINILM)).toEqual([])
  })

  it('drops the record when the staging run rejects', async () => {
    const ctx = await seed()
    stubBridge()
    vi.mocked(startSwap).mockRejectedValue(new Error('provider down'))

    await expect(startStorySwap('s3', { modelId: MINILM, backend: 'local' }, ctx)).rejects.toThrow(
      'provider down',
    )
    expect(storyIdsWithAdmittedLocalTarget(MINILM)).toEqual([])
  })

  it('records nothing for a provider target', async () => {
    const ctx = await seed()
    stubBridge()

    const swap = startStorySwap(
      's3',
      { modelId: 'text-embedding-3-small', backend: 'provider', providerId: 'prov1' },
      ctx,
    )

    expect(storyIdsWithAdmittedLocalTarget('text-embedding-3-small')).toEqual([])
    await swap.catch(() => {})
  })
})
