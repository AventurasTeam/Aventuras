import { eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ZodError } from 'zod'

import {
  AGENT_IDS,
  hasFetchedModelList,
  type CatalogEntry,
  type ProviderDefaultsTable,
} from '@/lib/ai'
import {
  APP_SETTINGS_DEFAULTS,
  APP_SETTINGS_SINGLETON_ID,
  appSettings,
  type ModelProfile,
  type ProviderInstance,
  type SqlOp,
} from '@/lib/db'
import { createTestDb } from '@/lib/db/__tests__/test-db'
import {
  __resetDiagnosticsGate,
  __resetHttpCallKnownSecrets,
  clearBuffers,
  configureDiagnosticsGate,
  getDiagnosticsSnapshot,
  registerProviderSecrets,
} from '@/lib/diagnostics'
import { __addTestUiLanguage, __resetUiLanguages, resolveStoredUiLanguage } from '@/lib/i18n'
import { appSettingsStore, rehydrateAppSettings, resetAllStores } from '@/lib/stores'

import {
  completeOnboarding,
  writeOnboardingBasics,
  type OnboardingBasics,
  type OnboardingEmbedderPick,
} from './onboarding'
import type { OnboardingProviderInput } from './onboarding-values'
import { resetAppSettings } from './reset'

type TestDb = Awaited<ReturnType<typeof createTestDb>>
type RawRow = Record<string, unknown>

let t: TestDb
const ctx = () => ({ db: t.db, runInTransaction: t.runInTransaction })

const FETCHED_AT = Date.UTC(2026, 11, 18, 9)
const STAMP = Date.UTC(2026, 11, 18, 10)
const PROF_ID = /^prof_[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/

// C10's fixture: ids the shipped table lacks, so a seed carrying them read this table.
const FIXTURE_TABLE: ProviderDefaultsTable = {
  openrouter: {
    narrative: { modelId: 'fx/narrative', temperature: 0.8 },
    agentProfiles: [
      {
        name: 'Fast tasks',
        description: 'Fixture routine agents',
        defaults: { modelId: 'fx/fast', reasoning: 'low' },
      },
      {
        name: 'Heavy reasoning',
        description: 'Fixture chapter close',
        defaults: { modelId: 'fx/heavy', reasoning: 'high' },
      },
    ],
    defaultAssignments: {
      classifier: 'Fast tasks',
      translation: 'Fast tasks',
      suggestion: 'Fast tasks',
      'lore-mgmt': 'Heavy reasoning',
      retrieval: 'Fast tasks',
      'wizard-assist': 'Fast tasks',
    },
  },
}
const FIXTURE_LISTED: readonly CatalogEntry[] = [
  { id: 'fx/narrative', contextWindow: 131_072, toolCalling: true },
  { id: 'fx/fast' },
  { id: 'fx/heavy' },
]
const LOCAL_PICK: OnboardingEmbedderPick = { backend: 'local', modelId: 'Xenova/all-MiniLM-L6-v2' }

function native(entries: readonly CatalogEntry[] = FIXTURE_LISTED): OnboardingProviderInput {
  return {
    id: 'prov-onb',
    type: 'openrouter',
    apiKey: 'sk-or-onboarding',
    fetched: { entries, at: FETCHED_AT },
  }
}

function compatible(fetched: OnboardingProviderInput['fetched']): OnboardingProviderInput {
  return {
    id: 'prov-onb',
    type: 'openai-compatible',
    apiKey: 'sk-compat-onboarding',
    endpoint: 'http://localhost:11434/v1',
    fetched,
  }
}

function listed(...entries: CatalogEntry[]): NonNullable<OnboardingProviderInput['fetched']> {
  return { entries, at: FETCHED_AT }
}

const basics = (): OnboardingBasics => ({
  themeId: 'dark',
  density: 'compact',
  uiLanguage: resolveStoredUiLanguage('de'),
})

beforeEach(async () => {
  vi.useFakeTimers({ now: STAMP, toFake: ['Date'] })
  // A second bundled language, so the language write is a change the row shows.
  __addTestUiLanguage('de', {})
  t = await createTestDb()
})
afterEach(() => {
  vi.useRealTimers()
  resetAllStores()
  __resetUiLanguages()
})

async function seedRow(overrides: Partial<typeof appSettings.$inferInsert> = {}): Promise<void> {
  await t.db.insert(appSettings).values({
    id: APP_SETTINGS_SINGLETON_ID,
    ...APP_SETTINGS_DEFAULTS,
    ...overrides,
  })
  expect(await rehydrateAppSettings(t.db)).toEqual({ status: 'ok' })
}

const EARLIER: ProviderInstance = {
  id: 'prov-old',
  type: 'openrouter',
  displayName: 'OpenRouter',
  apiKey: 'sk-or-old',
  favoriteModelIds: [],
}

// A dev database that already holds set profiles and an assignment, which a seed that ran replaces.
async function seedEarlierProviderRow(): Promise<void> {
  const modelRef = { providerId: EARLIER.id, modelId: 'old/model' }
  await seedRow({
    providers: [EARLIER],
    defaultProviderId: EARLIER.id,
    profiles: [
      { id: 'prof-old-narrative', kind: 'narrative', name: 'Narrative', modelRef },
      { id: 'prof-old-agent', kind: 'agent', name: 'Old tasks', modelRef },
    ],
    assignments: { classifier: 'prof-old-agent' },
  })
}

function rawRow(): RawRow {
  return t.sqlite
    .prepare('SELECT * FROM app_settings WHERE id = ?')
    .get(APP_SETTINGS_SINGLETON_ID) as RawRow
}

async function storedRow() {
  const [row] = await t.db
    .select()
    .from(appSettings)
    .where(eq(appSettings.id, APP_SETTINGS_SINGLETON_ID))
  return row
}

function named(profiles: readonly ModelProfile[], name: string): ModelProfile {
  const profile = profiles.find((p) => p.name === name)
  if (profile === undefined) throw new Error(`no profile named ${name}`)
  return profile
}

// The store's re-read fails while the batch's own columns still land: the schema rejects it.
function corruptAppearance(): void {
  t.sqlite.exec(`UPDATE app_settings SET appearance = json('{"density":"x"}')`)
}

function basicsAndStamp() {
  const row = rawRow()
  const appearance = JSON.parse(row.appearance as string) as { themeId?: string; density?: string }
  return {
    themeId: appearance.themeId,
    density: appearance.density,
    uiLanguage: row.ui_language,
    stamp: row.onboarding_completed_at,
  }
}

// Counts the batches and the selects reaching the database (the store's re-read is one).
function counted(run: (ops: SqlOp[]) => Promise<void> = (ops) => t.runInTransaction(ops)) {
  let selects = 0
  const db = new Proxy(t.db, {
    get(target, prop) {
      const value = Reflect.get(target, prop) as unknown
      if (typeof value !== 'function') return value
      if (prop !== 'select') return value.bind(target)
      return (...args: unknown[]) => {
        selects += 1
        return (value as (...a: unknown[]) => unknown).apply(target, args)
      }
    },
  })
  const runInTransaction = vi.fn(run)
  return { ctx: { db, runInTransaction }, runInTransaction, selects: () => selects }
}

const SETTER_FAILED = 'action_layer.onboarding_basics_setter_failed'
const BASICS_SECRET = 'sk-basics-onboarding-0001'

function logsOf(kind: string): Record<string, unknown>[] {
  return getDiagnosticsSnapshot()
    .logEntries.filter((entry) => entry.kind === kind)
    .map((entry) => entry.fields)
}

describe('writeOnboardingBasics', () => {
  beforeEach(() => {
    clearBuffers()
    configureDiagnosticsGate({ isEnabled: () => true, isDebugEnabled: () => false })
  })
  afterEach(() => {
    __resetDiagnosticsGate()
    __resetHttpCallKnownSecrets()
    clearBuffers()
  })

  it('writes the theme, then the density, then the language, each re-read', async () => {
    await seedRow()
    const after: ReturnType<typeof basicsAndStamp>[] = []
    const { ctx: counting, selects } = counted(async (ops) => {
      await t.runInTransaction(ops)
      after.push(basicsAndStamp())
    })

    expect(await writeOnboardingBasics(basics(), counting)).toEqual({ stale: false })

    expect(after).toEqual([
      { themeId: 'dark', density: 'default', uiLanguage: 'en', stamp: null },
      { themeId: 'dark', density: 'compact', uiLanguage: 'en', stamp: null },
      { themeId: 'dark', density: 'compact', uiLanguage: 'de', stamp: null },
    ])
    expect(selects()).toBe(3)
    expect(appSettingsStore.getAppSettings()).toMatchObject({
      appearance: { themeId: 'dark', density: 'compact' },
      uiLanguage: 'de',
    })
  })

  it('remembers a stale write and still runs the next two', async () => {
    await seedRow()
    corruptAppearance()

    expect(await writeOnboardingBasics(basics(), ctx())).toEqual({ stale: true })

    expect(logsOf(SETTER_FAILED)).toStrictEqual([])
    // The theme's re-read failed on the corrupt density; the density write repaired the row.
    expect(appSettingsStore.getAppSettings()).toMatchObject({
      appearance: { themeId: 'dark', density: 'compact' },
      uiLanguage: 'de',
    })
  })

  it('rejects at once on any other failure, the earlier write landed', async () => {
    await seedRow()
    let batches = 0
    const { ctx: counting, runInTransaction } = counted(async (ops) => {
      batches += 1
      if (batches === 2) throw new Error('disk full')
      await t.runInTransaction(ops)
    })

    await expect(writeOnboardingBasics(basics(), counting)).rejects.toThrow('disk full')

    expect(runInTransaction).toHaveBeenCalledTimes(2)
    expect(basicsAndStamp()).toEqual({
      themeId: 'dark',
      density: 'default',
      uiLanguage: 'en',
      stamp: null,
    })
  })

  it.each([
    [1, 'theme'],
    [2, 'density'],
    [3, 'language'],
  ])(
    'logs batch %s failing as the %s setter, its message redacted, and rejects with the error unchanged',
    async (failing, setter) => {
      await seedRow()
      registerProviderSecrets({ apiKey: BASICS_SECRET })
      const failure = new Error(`disk full near ${BASICS_SECRET}`)
      let batches = 0
      const { ctx: counting } = counted(async (ops) => {
        batches += 1
        if (batches === failing) throw failure
        await t.runInTransaction(ops)
      })

      await expect(writeOnboardingBasics(basics(), counting)).rejects.toBe(failure)

      expect(logsOf(SETTER_FAILED)).toStrictEqual([{ setter, error: 'disk full near ***' }])
    },
  )
})

describe('completeOnboarding · Finish', () => {
  it('native: the provider, the pointer, the seed, the embedder and the stamp in one transaction, then one re-read', async () => {
    await seedRow()
    const { ctx: counting, runInTransaction, selects } = counted()

    expect(
      await completeOnboarding(
        { kind: 'finish', provider: native(), embedder: LOCAL_PICK },
        counting,
        { table: FIXTURE_TABLE },
      ),
    ).toEqual({ narrativeModelId: 'fx/narrative' })

    expect(runInTransaction).toHaveBeenCalledTimes(1)
    expect(runInTransaction.mock.calls[0][0]).toHaveLength(5)
    expect(selects()).toBe(1)
    const row = await storedRow()
    expect(row).toMatchObject({
      defaultProviderId: 'prov-onb',
      embeddingModelId: LOCAL_PICK.modelId,
      embeddingProviderId: null,
      onboardingCompletedAt: STAMP,
    })
    expect(row.defaultStorySettings.embeddingBackend).toBe('local')
    expect(appSettingsStore.getAppSettings().onboardingCompletedAt).toBe(STAMP)
  })

  it('native: the provider carries the fetched list as its cache, which reads as fetched', async () => {
    await seedRow()

    await completeOnboarding({ kind: 'finish', provider: native(), embedder: LOCAL_PICK }, ctx(), {
      table: FIXTURE_TABLE,
    })

    const { providers } = await storedRow()
    expect(providers).toHaveLength(1)
    const [provider] = providers
    expect(provider).toStrictEqual({
      id: 'prov-onb',
      type: 'openrouter',
      displayName: 'OpenRouter',
      apiKey: 'sk-or-onboarding',
      favoriteModelIds: [],
      cachedModels: [
        {
          id: 'fx/narrative',
          capabilities: { contextWindow: 131_072, toolCalling: true },
          listed: true,
        },
        { id: 'fx/fast', listed: true },
        { id: 'fx/heavy', listed: true },
      ],
      cachedAt: FETCHED_AT,
    })
    expect(hasFetchedModelList(provider)).toBe(true)
  })

  it("native: the profiles and assignments equal the fixture entry's", async () => {
    await seedRow()

    await completeOnboarding({ kind: 'finish', provider: native(), embedder: LOCAL_PICK }, ctx(), {
      table: FIXTURE_TABLE,
    })

    const { profiles, assignments } = await storedRow()
    expect(profiles).toStrictEqual([
      {
        id: expect.stringMatching(PROF_ID),
        kind: 'narrative',
        name: 'Narrative',
        temperature: 0.8,
        modelRef: { providerId: 'prov-onb', modelId: 'fx/narrative' },
      },
      {
        id: expect.stringMatching(PROF_ID),
        kind: 'agent',
        name: 'Fast tasks',
        description: 'Fixture routine agents',
        reasoning: 'low',
        modelRef: { providerId: 'prov-onb', modelId: 'fx/fast' },
      },
      {
        id: expect.stringMatching(PROF_ID),
        kind: 'agent',
        name: 'Heavy reasoning',
        description: 'Fixture chapter close',
        reasoning: 'high',
        modelRef: { providerId: 'prov-onb', modelId: 'fx/heavy' },
      },
    ])
    const fast = named(profiles, 'Fast tasks').id
    const heavy = named(profiles, 'Heavy reasoning').id
    expect(assignments).toStrictEqual({
      classifier: fast,
      translation: fast,
      suggestion: fast,
      'lore-mgmt': heavy,
      retrieval: fast,
      'wizard-assist': fast,
    })
  })

  it('drops a stored effectiveDim when it sets another embedder', async () => {
    await seedRow({
      embeddingModelId: 'onnx-community/embeddinggemma-300m-ONNX',
      defaultStorySettings: {
        ...APP_SETTINGS_DEFAULTS.defaultStorySettings,
        embeddingBackend: 'local',
        effectiveDim: 512,
      },
    })

    await completeOnboarding({ kind: 'finish', provider: native(), embedder: LOCAL_PICK }, ctx(), {
      table: FIXTURE_TABLE,
    })

    const { defaultStorySettings, embeddingModelId } = await storedRow()
    expect(embeddingModelId).toBe(LOCAL_PICK.modelId)
    expect(Object.hasOwn(defaultStorySettings, 'effectiveDim')).toBe(false)
    expect(defaultStorySettings.embeddingBackend).toBe('local')
  })

  it("provider embedder: the probed dimension lands in the new provider's cache with the pointers, in the one transaction", async () => {
    await seedRow()
    const { ctx: counting, runInTransaction } = counted()
    const provider = compatible(
      listed({ id: 'chat-a' }, { id: 'chat-b' }, { id: 'text-embed-1', embedding: true }),
    )

    expect(
      await completeOnboarding(
        {
          kind: 'finish',
          provider,
          embedder: { backend: 'provider', modelId: 'text-embed-1', dim: 768 },
        },
        counting,
        { table: FIXTURE_TABLE },
      ),
    ).toEqual({ narrativeModelId: null })

    // No separate dimension write: the dimension rides in the provider insert.
    expect(runInTransaction).toHaveBeenCalledTimes(1)
    expect(runInTransaction.mock.calls[0][0]).toHaveLength(5)
    const row = await storedRow()
    expect(row.providers[0].cachedModels).toStrictEqual([
      { id: 'chat-a', listed: true },
      { id: 'chat-b', listed: true },
      { id: 'text-embed-1', capabilities: { embedding: true, embeddingDim: 768 }, listed: true },
    ])
    expect(row).toMatchObject({
      embeddingProviderId: 'prov-onb',
      embeddingModelId: 'text-embed-1',
    })
    expect(row.defaultStorySettings.embeddingBackend).toBe('provider')
  })
})

describe('completeOnboarding · the result', () => {
  it.each<[string, OnboardingProviderInput, string | null]>([
    ['a native type whose narrative default the list holds', native(), 'fx/narrative'],
    [
      'a native type whose narrative default the list lacks',
      native([{ id: 'fx/fast' }, { id: 'fx/heavy' }]),
      null,
    ],
    ['a type with no entry', { ...native(), type: 'nvidia-nim' }, null],
    [
      'an OpenAI-compatible list of two chat models',
      compatible(listed({ id: 'chat-a' }, { id: 'chat-b' })),
      null,
    ],
    ['an OpenAI-compatible list of one chat model', compatible(listed({ id: 'chat-a' })), 'chat-a'],
  ])('%s: reports the model the seed left set', async (_label, provider, narrativeModelId) => {
    await seedEarlierProviderRow()

    expect(
      await completeOnboarding({ kind: 'seed', provider }, ctx(), { table: FIXTURE_TABLE }),
    ).toEqual({ narrativeModelId })

    const narrative = (await storedRow()).profiles.find((p) => p.kind === 'narrative')
    expect(narrative?.modelRef?.modelId ?? null).toBe(narrativeModelId)
  })
})

describe('completeOnboarding · the skips', () => {
  it('seed (Skip on Step 4, the advanced-setup link): the provider, the pointer, the seed and the stamp, no embedder', async () => {
    await seedRow()
    const { ctx: counting, runInTransaction, selects } = counted()

    expect(
      await completeOnboarding({ kind: 'seed', provider: native() }, counting, {
        table: FIXTURE_TABLE,
      }),
    ).toEqual({ narrativeModelId: 'fx/narrative' })

    expect(runInTransaction).toHaveBeenCalledTimes(1)
    expect(runInTransaction.mock.calls[0][0]).toHaveLength(4)
    expect(selects()).toBe(1)
    const row = await storedRow()
    expect(row.providers.map((p) => p.id)).toEqual(['prov-onb'])
    expect(row.profiles.map((p) => p.name)).toEqual(['Narrative', 'Fast tasks', 'Heavy reasoning'])
    expect(row).toMatchObject({
      defaultProviderId: 'prov-onb',
      embeddingModelId: null,
      embeddingProviderId: null,
      onboardingCompletedAt: STAMP,
    })
    expect(row.defaultStorySettings.embeddingBackend).toBeUndefined()
  })

  it('stamp (Skip on Steps 2 and 3, the Step 2 footer link): the stamp alone', async () => {
    await seedRow()
    const before = rawRow()
    const { ctx: counting, runInTransaction } = counted()

    expect(await completeOnboarding({ kind: 'stamp' }, counting)).toEqual({
      narrativeModelId: null,
    })

    expect(runInTransaction).toHaveBeenCalledTimes(1)
    const { onboarding_completed_at: stamp, updated_at: updatedAt, ...rest } = rawRow()
    const { onboarding_completed_at: unset, updated_at: _updatedBefore, ...restBefore } = before
    expect(unset).toBeNull()
    expect(stamp).toBe(STAMP)
    expect(updatedAt).toBe(STAMP)
    expect(rest).toEqual(restBefore)
    expect(appSettingsStore.getAppSettings().onboardingCompletedAt).toBe(STAMP)
  })

  it("skip-basics (Skip on Step 1): Step 1's values, then the stamp", async () => {
    await seedRow()
    const after: ReturnType<typeof basicsAndStamp>[] = []
    const { ctx: counting } = counted(async (ops) => {
      await t.runInTransaction(ops)
      after.push(basicsAndStamp())
    })

    expect(await completeOnboarding({ kind: 'skip-basics', basics: basics() }, counting)).toEqual({
      narrativeModelId: null,
    })

    expect(after).toEqual([
      { themeId: 'dark', density: 'default', uiLanguage: 'en', stamp: null },
      { themeId: 'dark', density: 'compact', uiLanguage: 'en', stamp: null },
      { themeId: 'dark', density: 'compact', uiLanguage: 'de', stamp: null },
      { themeId: 'dark', density: 'compact', uiLanguage: 'de', stamp: STAMP },
    ])
    expect((await storedRow()).providers).toEqual([])
  })

  it('skip-basics: a stale basics write still resolves once the stamp re-reads', async () => {
    await seedRow()
    corruptAppearance()

    expect(await completeOnboarding({ kind: 'skip-basics', basics: basics() }, ctx())).toEqual({
      narrativeModelId: null,
    })

    expect(appSettingsStore.getAppSettings()).toMatchObject({
      onboardingCompletedAt: STAMP,
      appearance: { density: 'compact' },
    })
  })

  it('skip-basics: a failed basics write rejects before the stamp', async () => {
    await seedRow()
    const { ctx: counting, runInTransaction } = counted(() =>
      Promise.reject(new Error('disk full')),
    )

    await expect(
      completeOnboarding({ kind: 'skip-basics', basics: basics() }, counting),
    ).rejects.toThrow('disk full')

    expect(runInTransaction).toHaveBeenCalledTimes(1)
    expect(rawRow().onboarding_completed_at).toBeNull()
  })
})

describe('completeOnboarding · failures', () => {
  it('a transaction that throws leaves the row as it was, stamp null, and rejects with its error', async () => {
    await seedRow()
    const before = rawRow()
    const failing = {
      db: t.db,
      // After the exit's own statements, so they ran and the rollback undoes them.
      runInTransaction: (ops: SqlOp[]) =>
        t.runInTransaction([...ops, { sql: 'SELECT * FROM no_such_table', params: [] }]),
    }

    await expect(
      completeOnboarding({ kind: 'finish', provider: native(), embedder: LOCAL_PICK }, failing, {
        table: FIXTURE_TABLE,
      }),
    ).rejects.toThrow(/no such table/)

    expect(rawRow()).toEqual(before)
    expect(appSettingsStore.getAppSettings().onboardingCompletedAt).toBeNull()
  })

  it('a re-read that fails after the commit rejects with AppSettingsStaleStoreError, the exit landed', async () => {
    await seedRow()
    corruptAppearance()

    const error = await completeOnboarding({ kind: 'seed', provider: native() }, ctx(), {
      table: FIXTURE_TABLE,
    }).catch((e: unknown) => e)

    expect(error).toHaveProperty('name', 'AppSettingsStaleStoreError')
    expect(rawRow().onboarding_completed_at).toBe(STAMP)
    expect(rawRow().default_provider_id).toBe('prov-onb')
  })

  it('a provider value the schema refuses rejects before any SQL', async () => {
    await seedRow()
    const { ctx: counting, runInTransaction, selects } = counted()

    await expect(
      completeOnboarding(
        { kind: 'seed', provider: { ...native(), apiKey: 'sk-or-onboarding\n' } },
        counting,
        { table: FIXTURE_TABLE },
      ),
    ).rejects.toBeInstanceOf(ZodError)

    expect(runInTransaction).not.toHaveBeenCalled()
    expect(selects()).toBe(0)
  })
})

describe('completeOnboarding · the single-model pick', () => {
  it('one listed chat model, on Skip on Step 4: the narrative and Default on it, every registry agent on Default', async () => {
    await seedRow()

    await completeOnboarding(
      { kind: 'seed', provider: compatible(listed({ id: 'chat-a' })) },
      ctx(),
      { table: FIXTURE_TABLE },
    )

    const { profiles, assignments } = await storedRow()
    const modelRef = { providerId: 'prov-onb', modelId: 'chat-a' }
    expect(profiles).toStrictEqual([
      { id: expect.stringMatching(PROF_ID), kind: 'narrative', name: 'Narrative', modelRef },
      {
        id: expect.stringMatching(PROF_ID),
        kind: 'agent',
        name: 'Default',
        description: 'One model for every task',
        modelRef,
      },
    ])
    const defaultId = named(profiles, 'Default').id
    expect(assignments).toStrictEqual(
      Object.fromEntries(AGENT_IDS.map((agent) => [agent, defaultId])),
    )
  })

  it('one chat model beside one embedding model, on Finish: the chat model', async () => {
    await seedRow()

    expect(
      await completeOnboarding(
        {
          kind: 'finish',
          provider: compatible(listed({ id: 'chat-a' }, { id: 'text-embed-1', embedding: true })),
          embedder: { backend: 'provider', modelId: 'text-embed-1', dim: 768 },
        },
        ctx(),
        { table: FIXTURE_TABLE },
      ),
    ).toEqual({ narrativeModelId: 'chat-a' })

    const { profiles } = await storedRow()
    expect(profiles.map((p) => [p.name, p.modelRef?.modelId])).toEqual([
      ['Narrative', 'chat-a'],
      ['Default', 'chat-a'],
    ])
  })

  it.each<[string, OnboardingProviderInput]>([
    [
      'an OpenAI-compatible list of two chat models',
      compatible(listed({ id: 'chat-a' }, { id: 'chat-b' })),
    ],
    [
      'an OpenAI-compatible list of embedding models only',
      compatible(listed({ id: 'text-embed-1', embedding: true })),
    ],
    ['an OpenAI-compatible fetch that failed', compatible(null)],
    ['a native type with no entry', { ...native(), type: 'nvidia-nim' }],
  ])('%s: the narrative unset, no agent profile, no assignments', async (_label, provider) => {
    await seedEarlierProviderRow()

    await completeOnboarding({ kind: 'seed', provider }, ctx(), { table: FIXTURE_TABLE })

    const { profiles, assignments } = await storedRow()
    expect(profiles).toStrictEqual([
      { id: expect.stringMatching(PROF_ID), kind: 'narrative', name: 'Narrative' },
    ])
    expect(assignments).toStrictEqual({})
  })

  it('a native type whose list holds one chat model seeds its own entry, never Default', async () => {
    await seedRow()

    await completeOnboarding({ kind: 'seed', provider: native([{ id: 'only-chat' }]) }, ctx(), {
      table: FIXTURE_TABLE,
    })

    const { profiles } = await storedRow()
    expect(profiles.map((p) => [p.name, p.modelRef?.modelId])).toEqual([
      ['Narrative', undefined],
      ['Fast tasks', undefined],
      ['Heavy reasoning', undefined],
    ])
  })
})

describe('completeOnboarding · a database that already holds a provider', () => {
  it('names the new one after the type with the next free suffix and makes it the default', async () => {
    await seedRow({ providers: [EARLIER], defaultProviderId: EARLIER.id })

    await completeOnboarding({ kind: 'seed', provider: native() }, ctx(), { table: FIXTURE_TABLE })

    const { providers, defaultProviderId } = appSettingsStore.getAppSettings()
    expect(providers.map((p) => [p.id, p.displayName])).toEqual([
      ['prov-old', 'OpenRouter'],
      ['prov-onb', 'OpenRouter (2)'],
    ])
    expect(defaultProviderId).toBe('prov-onb')
  })
})

describe('the stamp and a full settings reset', () => {
  it('after a stamped exit, resetAppSettings leaves the stamp null in the store', async () => {
    await seedRow()
    await completeOnboarding({ kind: 'stamp' }, ctx())
    expect(appSettingsStore.getAppSettings().onboardingCompletedAt).toBe(STAMP)

    expect(await resetAppSettings(ctx(), resolveStoredUiLanguage('en'))).toEqual({ status: 'ok' })

    expect(appSettingsStore.getAppSettings().onboardingCompletedAt).toBeNull()
  })
})
