import { eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import {
  hasFetchedModelList,
  type ProviderDefaultsTable,
  type ProviderTypeDefaults,
} from '@/lib/ai'
import {
  APP_SETTINGS_DEFAULTS,
  APP_SETTINGS_SINGLETON_ID,
  appSettings,
  DEFAULT_NARRATIVE_PROFILE_ID,
  type ModelProfile,
  type ProviderInstance,
} from '@/lib/db'
import { createTestDb } from '@/lib/db/__tests__/test-db'
import { appSettingsStore, rehydrateAppSettings, resetAllStores } from '@/lib/stores'

import { clearModelCache, storeModelCatalog } from './catalog-store'
import { removeCustomModelId } from './model-lists'
import { buildProfileSeedOps, resetProfiles } from './provider-defaults'
import { recordProviderEmbeddingDim, updateProvider } from './providers'

let t: Awaited<ReturnType<typeof createTestDb>>
const ctx = () => ({ db: t.db, runInTransaction: t.runInTransaction })
// What the confirm counted: the panel counts the store's profiles when Reset is pressed, reading
// them in the same render.
const shown = () => ({ profileIds: appSettingsStore.getAppSettings().profiles.map((p) => p.id) })

beforeEach(async () => {
  t = await createTestDb()
})
afterEach(() => {
  resetAllStores()
})

const PROF_ID = /^prof_[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/

const ANTHROPIC_DEFAULTS: ProviderTypeDefaults = {
  // structuredOutput is agent-only: the narrative profile must not take it.
  narrative: { modelId: 'claude-narrative', temperature: 0.9, structuredOutput: 'force-on' },
  agentProfiles: [
    {
      name: 'Fast tasks',
      description: 'Cheap routine agents',
      defaults: { modelId: 'claude-fast', temperature: 0.2, structuredOutput: 'auto' },
    },
    {
      name: 'Heavy reasoning',
      description: 'Chapter-close work',
      defaults: { modelId: 'claude-heavy', maxOutput: 8000, timeout: 600 },
    },
  ],
  defaultAssignments: {
    classifier: 'Fast tasks',
    suggestion: 'Fast tasks',
    'wizard-assist': 'Fast tasks',
    'lore-mgmt': 'Heavy reasoning',
  },
}
const TABLE: ProviderDefaultsTable = { anthropic: ANTHROPIC_DEFAULTS }
const ALL_LISTED = ['claude-narrative', 'claude-fast', 'claude-heavy']
const AS_WRITTEN = [
  ['Narrative', 'claude-narrative'],
  ['Fast tasks', 'claude-fast'],
  ['Heavy reasoning', 'claude-heavy'],
]

const ANTHROPIC: ProviderInstance = {
  id: 'prov-a',
  type: 'anthropic',
  displayName: 'Anthropic',
  apiKey: 'sk-ant-defaults',
  favoriteModelIds: [],
}
const LOCAL: ProviderInstance = {
  id: 'prov-o',
  type: 'openai-compatible',
  displayName: 'Local',
  apiKey: 'sk-local-defaults',
  endpoint: 'http://x/v1',
  favoriteModelIds: [],
}

// What a seed replaces: both profiles, and a slot the defaults don't name.
const OLD_NARRATIVE: ModelProfile = {
  id: 'prof-old-narrative',
  kind: 'narrative',
  name: 'Narrative',
  modelRef: { providerId: 'prov-a', modelId: 'old-model' },
}
const OLD_AGENT: ModelProfile = { id: 'prof-old-agent', kind: 'agent', name: 'Mine' }

async function seedRow(overrides: Partial<typeof appSettings.$inferInsert>): Promise<void> {
  await t.db.insert(appSettings).values({
    id: APP_SETTINGS_SINGLETON_ID,
    ...APP_SETTINGS_DEFAULTS,
    profiles: [OLD_NARRATIVE, OLD_AGENT],
    assignments: { translation: OLD_AGENT.id },
    ...overrides,
  })
  expect(await rehydrateAppSettings(t.db)).toEqual({ status: 'ok' })
}

async function storedSeed(): Promise<{
  profiles: ModelProfile[]
  assignments: Record<string, string>
}> {
  const [row] = await t.db
    .select({ profiles: appSettings.profiles, assignments: appSettings.assignments })
    .from(appSettings)
    .where(eq(appSettings.id, APP_SETTINGS_SINGLETON_ID))
  return row
}

function rawSeed(): unknown {
  return t.sqlite
    .prepare('SELECT profiles, assignments FROM app_settings WHERE id = ?')
    .get(APP_SETTINGS_SINGLETON_ID)
}

function named(profiles: readonly ModelProfile[], name: string): ModelProfile {
  const profile = profiles.find((p) => p.name === name)
  if (profile === undefined) throw new Error(`no profile named ${name}`)
  return profile
}

function storedProvider(id: string): ProviderInstance {
  const provider = appSettingsStore.getAppSettings().providers.find((p) => p.id === id)
  if (provider === undefined) throw new Error(`the store holds no provider ${id}`)
  return provider
}

const seededModels = () =>
  appSettingsStore.getAppSettings().profiles.map((p) => [p.name, p.modelRef?.modelId])

// A provider as a landed fetch leaves it: `cachedAt` set and every listed id flagged.
function withFetchedList(provider: ProviderInstance, ids: readonly string[]): ProviderInstance {
  return { ...provider, cachedAt: 1, cachedModels: ids.map((id) => ({ id, listed: true })) }
}

function seedFor(provider: ProviderInstance) {
  return buildProfileSeedOps({ provider, table: TABLE }, t.db)
}

describe('buildProfileSeedOps', () => {
  beforeEach(async () => {
    await seedRow({ providers: [ANTHROPIC], defaultProviderId: ANTHROPIC.id })
  })

  it('seeds the narrative and agent profiles under fresh ids, and the matrix by name', async () => {
    await t.runInTransaction(seedFor(withFetchedList(ANTHROPIC, ALL_LISTED)))

    const { profiles, assignments } = await storedSeed()
    expect(profiles).toStrictEqual([
      {
        id: expect.stringMatching(PROF_ID),
        kind: 'narrative',
        name: 'Narrative',
        temperature: 0.9,
        modelRef: { providerId: 'prov-a', modelId: 'claude-narrative' },
      },
      {
        id: expect.stringMatching(PROF_ID),
        kind: 'agent',
        name: 'Fast tasks',
        description: 'Cheap routine agents',
        temperature: 0.2,
        structuredOutput: 'auto',
        modelRef: { providerId: 'prov-a', modelId: 'claude-fast' },
      },
      {
        id: expect.stringMatching(PROF_ID),
        kind: 'agent',
        name: 'Heavy reasoning',
        description: 'Chapter-close work',
        maxOutput: 8000,
        timeout: 600,
        modelRef: { providerId: 'prov-a', modelId: 'claude-heavy' },
      },
    ])
    const ids = profiles.map((p) => p.id)
    expect(new Set(ids).size).toBe(3)
    expect(ids).not.toContain(DEFAULT_NARRATIVE_PROFILE_ID)
    const fast = named(profiles, 'Fast tasks').id
    const heavy = named(profiles, 'Heavy reasoning').id
    expect(assignments).toStrictEqual({
      classifier: fast,
      suggestion: fast,
      'wizard-assist': fast,
      'lore-mgmt': heavy,
    })
  })

  it('gives every build fresh ids', async () => {
    await t.runInTransaction(seedFor(withFetchedList(ANTHROPIC, ALL_LISTED)))
    const first = (await storedSeed()).profiles.map((p) => p.id)

    await t.runInTransaction(seedFor(withFetchedList(ANTHROPIC, ALL_LISTED)))

    const second = (await storedSeed()).profiles.map((p) => p.id)
    expect(second.filter((id) => first.includes(id))).toEqual([])
  })

  it('seeds a default whose model a non-empty list lacks without modelRef, keeping its fields and slots', async () => {
    await t.runInTransaction(
      seedFor(withFetchedList(ANTHROPIC, ['claude-narrative', 'claude-fast', 'other'])),
    )

    const { profiles, assignments } = await storedSeed()
    const heavy = named(profiles, 'Heavy reasoning')
    expect(heavy).toStrictEqual({
      id: expect.stringMatching(PROF_ID),
      kind: 'agent',
      name: 'Heavy reasoning',
      description: 'Chapter-close work',
      maxOutput: 8000,
      timeout: 600,
    })
    expect(assignments['lore-mgmt']).toBe(heavy.id)
    expect(profiles.map((p) => p.modelRef?.modelId)).toEqual([
      'claude-narrative',
      'claude-fast',
      undefined,
    ])
  })

  it('seeds every default as written from a provider with no fetched list (R25)', async () => {
    await t.runInTransaction(seedFor(ANTHROPIC))

    const { profiles } = await storedSeed()
    expect(profiles.map((p) => [p.name, p.modelRef?.modelId])).toEqual(AS_WRITTEN)
  })

  it('seeds one unset narrative profile and no assignments for a type with no entry', async () => {
    await t.runInTransaction(seedFor(withFetchedList(LOCAL, ['m-1'])))

    expect(await storedSeed()).toStrictEqual({
      profiles: [{ id: expect.stringMatching(PROF_ID), kind: 'narrative', name: 'Narrative' }],
      assignments: {},
    })
  })

  it('throws on an assignment naming a profile the entry does not hold', () => {
    const table: ProviderDefaultsTable = {
      anthropic: { ...ANTHROPIC_DEFAULTS, defaultAssignments: { classifier: 'Missing tasks' } },
    }

    expect(() => buildProfileSeedOps({ provider: ANTHROPIC, table }, t.db)).toThrow('Missing tasks')
  })

  it('returns one statement and writes nothing until it runs', async () => {
    const before = rawSeed()

    const ops = seedFor(withFetchedList(ANTHROPIC, ALL_LISTED))

    expect(ops).toHaveLength(1)
    expect(rawSeed()).toEqual(before)
    await t.runInTransaction(ops)
    expect(rawSeed()).not.toEqual(before)
    // An op builder re-reads nothing: the store still holds the old profiles.
    expect(appSettingsStore.getAppSettings().profiles).toEqual([OLD_NARRATIVE, OLD_AGENT])
  })
})

describe('buildProfileSeedOps — the shipped entries', () => {
  const FAST_DESCRIPTION = 'Cheap and quick, for routine agent tasks'
  const HEAVY_DESCRIPTION = 'Deeper reasoning, for chapter close'
  const shipped = (provider: ProviderInstance) => buildProfileSeedOps({ provider }, t.db)

  beforeEach(async () => {
    await seedRow({ providers: [ANTHROPIC], defaultProviderId: ANTHROPIC.id })
  })

  it("seeds Anthropic's entry: its ids, lore-mgmt on Heavy reasoning and every other agent on Fast tasks", async () => {
    await t.runInTransaction(
      shipped(withFetchedList(ANTHROPIC, ['claude-opus-5-5', 'claude-sonnet-5-5'])),
    )

    const { profiles, assignments } = await storedSeed()
    expect(profiles).toStrictEqual([
      {
        id: expect.stringMatching(PROF_ID),
        kind: 'narrative',
        name: 'Narrative',
        modelRef: { providerId: 'prov-a', modelId: 'claude-opus-5-5' },
      },
      {
        id: expect.stringMatching(PROF_ID),
        kind: 'agent',
        name: 'Fast tasks',
        description: FAST_DESCRIPTION,
        reasoning: 'low',
        modelRef: { providerId: 'prov-a', modelId: 'claude-sonnet-5-5' },
      },
      {
        id: expect.stringMatching(PROF_ID),
        kind: 'agent',
        name: 'Heavy reasoning',
        description: HEAVY_DESCRIPTION,
        reasoning: 'high',
        modelRef: { providerId: 'prov-a', modelId: 'claude-opus-5-5' },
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

  it('seeds every Anthropic default with its model as written when no list was fetched (R25)', async () => {
    await t.runInTransaction(shipped(ANTHROPIC))

    const { profiles } = await storedSeed()
    expect(profiles.map((p) => [p.name, p.modelRef?.modelId])).toEqual([
      ['Narrative', 'claude-opus-5-5'],
      ['Fast tasks', 'claude-sonnet-5-5'],
      ['Heavy reasoning', 'claude-opus-5-5'],
    ])
  })

  it('seeds every profile on claude-opus-5-5 without a model from a list lacking it, keeping lore-mgmt', async () => {
    await t.runInTransaction(
      shipped(withFetchedList(ANTHROPIC, ['claude-sonnet-5-5', 'claude-haiku-5'])),
    )

    const { profiles, assignments } = await storedSeed()
    expect(profiles.map((p) => [p.name, p.modelRef?.modelId])).toEqual([
      ['Narrative', undefined],
      ['Fast tasks', 'claude-sonnet-5-5'],
      ['Heavy reasoning', undefined],
    ])
    expect(named(profiles, 'Heavy reasoning').reasoning).toBe('high')
    expect(assignments['lore-mgmt']).toBe(named(profiles, 'Heavy reasoning').id)
  })
})

describe('buildProfileSeedOps — a name an entry holds twice', () => {
  const FAST = ANTHROPIC_DEFAULTS.agentProfiles[0]
  const tableWith = (
    agentProfiles: ProviderTypeDefaults['agentProfiles'],
  ): ProviderDefaultsTable => ({
    anthropic: {
      ...ANTHROPIC_DEFAULTS,
      agentProfiles,
      defaultAssignments: { classifier: FAST.name },
    },
  })

  it.each<[string, ProviderTypeDefaults['agentProfiles'], string]>([
    ['two agent profiles of one name', [FAST, { ...FAST, description: 'Again' }], 'Fast tasks'],
    ['an agent profile named Narrative', [FAST, { ...FAST, name: 'Narrative' }], 'Narrative'],
    [
      'names that differ only by case and edge spaces',
      [FAST, { ...FAST, name: ' fast tasks ' }],
      ' fast tasks ',
    ],
  ])('throws on %s', (_label, agentProfiles, name) => {
    expect(() =>
      buildProfileSeedOps({ provider: ANTHROPIC, table: tableWith(agentProfiles) }, t.db),
    ).toThrow(`Provider defaults name "${name}" twice`)
  })

  it('refuses the reset before it writes anything', async () => {
    await seedRow({ providers: [ANTHROPIC], defaultProviderId: ANTHROPIC.id })
    const before = rawSeed()

    await expect(
      resetProfiles(shown(), ctx(), {
        table: tableWith([FAST, { ...FAST, description: 'Again' }]),
      }),
    ).rejects.toThrow('Provider defaults name "Fast tasks" twice')

    expect(rawSeed()).toEqual(before)
  })
})

describe('resetProfiles', () => {
  it("re-seeds from the default provider's listed ids and replaces both columns", async () => {
    await seedRow({
      providers: [
        {
          ...ANTHROPIC,
          cachedModels: [
            { id: 'claude-narrative', listed: true },
            { id: 'claude-fast', listed: true },
          ],
          cachedAt: 1,
        },
      ],
      defaultProviderId: ANTHROPIC.id,
    })

    expect(await resetProfiles(shown(), ctx(), { table: TABLE })).toEqual({
      path: 'defaults',
      sourceType: 'anthropic',
    })

    expect(seededModels()).toEqual([
      ['Narrative', 'claude-narrative'],
      ['Fast tasks', 'claude-fast'],
      ['Heavy reasoning', undefined],
    ])
    const { profiles, assignments } = appSettingsStore.getAppSettings()
    expect(profiles.map((p) => p.id)).not.toContain(OLD_NARRATIVE.id)
    expect(profiles.map((p) => p.id)).not.toContain(OLD_AGENT.id)
    expect(Object.keys(assignments).sort()).toEqual([
      'classifier',
      'lore-mgmt',
      'suggestion',
      'wizard-assist',
    ])
    expect(await storedSeed()).toEqual({ profiles, assignments })
  })

  it('counts custom ids among the listed ids once a fetch stored a list', async () => {
    await seedRow({
      providers: [
        {
          ...ANTHROPIC,
          cachedModels: [{ id: 'claude-narrative', listed: true }],
          cachedAt: 1,
          customModelIds: ['claude-heavy'],
        },
      ],
      defaultProviderId: ANTHROPIC.id,
    })

    await resetProfiles(shown(), ctx(), { table: TABLE })

    expect(seededModels()).toEqual([
      ['Narrative', 'claude-narrative'],
      ['Fast tasks', undefined],
      ['Heavy reasoning', 'claude-heavy'],
    ])
  })

  it('seeds every default as written after Clear model cache, a custom id still stored', async () => {
    await seedRow({
      providers: [
        {
          ...ANTHROPIC,
          cachedModels: [{ id: 'claude-narrative', listed: true }, { id: 'claude-custom' }],
          cachedAt: 1,
          customModelIds: ['claude-custom'],
        },
      ],
      defaultProviderId: ANTHROPIC.id,
    })
    expect(hasFetchedModelList(storedProvider(ANTHROPIC.id))).toBe(true)
    await clearModelCache(ANTHROPIC.id, ctx())

    expect(await resetProfiles(shown(), ctx(), { table: TABLE })).toEqual({
      path: 'defaults',
      sourceType: 'anthropic',
    })
    expect(seededModels()).toEqual(AS_WRITTEN)
  })

  it('seeds every default as written after Clear model cache and then a probed dimension', async () => {
    await seedRow({
      providers: [
        {
          ...ANTHROPIC,
          cachedModels: [{ id: 'claude-narrative', listed: true }],
          cachedAt: 1,
          customModelIds: ['claude-custom'],
        },
      ],
      defaultProviderId: ANTHROPIC.id,
    })
    await clearModelCache(ANTHROPIC.id, ctx())
    expect(
      await recordProviderEmbeddingDim(
        { providerId: ANTHROPIC.id, modelId: 'embed-x', embeddingDim: 512, endpoint: undefined },
        ctx(),
      ),
    ).toBe('landed')
    expect(storedProvider(ANTHROPIC.id).cachedModels).toEqual([
      { id: 'embed-x', capabilities: { embedding: true, embeddingDim: 512 } },
    ])

    await resetProfiles(shown(), ctx(), { table: TABLE })

    expect(seededModels()).toEqual(AS_WRITTEN)
  })

  it('seeds every default as written after a fetch that listed nothing', async () => {
    await seedRow({
      providers: [
        {
          ...ANTHROPIC,
          cachedModels: [{ id: 'claude-custom' }],
          customModelIds: ['claude-custom'],
        },
      ],
      defaultProviderId: ANTHROPIC.id,
    })
    expect(
      await storeModelCatalog(
        ANTHROPIC.id,
        { endpoint: undefined, models: [], fetchedAt: 5 },
        ctx(),
      ),
    ).toBe('landed')
    expect(storedProvider(ANTHROPIC.id).cachedAt).toBe(5)

    await resetProfiles(shown(), ctx(), { table: TABLE })

    expect(seededModels()).toEqual(AS_WRITTEN)
  })

  it('seeds every default as written after a fetch that listed nothing and then a landed probe', async () => {
    await seedRow({ providers: [ANTHROPIC], defaultProviderId: ANTHROPIC.id })
    await storeModelCatalog(ANTHROPIC.id, { endpoint: undefined, models: [], fetchedAt: 5 }, ctx())
    expect(
      await recordProviderEmbeddingDim(
        { providerId: ANTHROPIC.id, modelId: 'embed-x', embeddingDim: 512, endpoint: undefined },
        ctx(),
      ),
    ).toBe('landed')
    expect(storedProvider(ANTHROPIC.id).cachedModels).toStrictEqual([
      { id: 'embed-x', capabilities: { embedding: true, embeddingDim: 512 } },
    ])
    expect(hasFetchedModelList(storedProvider(ANTHROPIC.id))).toBe(false)

    await resetProfiles(shown(), ctx(), { table: TABLE })

    expect(seededModels()).toEqual(AS_WRITTEN)
  })

  it('seeds every default as written after a fetch that listed nothing and a custom id removed', async () => {
    await seedRow({
      providers: [{ ...ANTHROPIC, cachedModels: [{ id: 'c2' }], customModelIds: ['c2'] }],
      defaultProviderId: ANTHROPIC.id,
    })
    await storeModelCatalog(ANTHROPIC.id, { endpoint: undefined, models: [], fetchedAt: 5 }, ctx())
    await removeCustomModelId(ANTHROPIC.id, 'c2', ctx())
    expect(storedProvider(ANTHROPIC.id).cachedModels).toEqual([])
    expect(hasFetchedModelList(storedProvider(ANTHROPIC.id))).toBe(false)

    await resetProfiles(shown(), ctx(), { table: TABLE })

    expect(seededModels()).toEqual(AS_WRITTEN)
  })

  it("doesn't count a removed custom id among the listed ids", async () => {
    const table: ProviderDefaultsTable = {
      anthropic: { ...ANTHROPIC_DEFAULTS, narrative: { modelId: 'c9', temperature: 0.9 } },
    }
    await seedRow({
      providers: [{ ...ANTHROPIC, cachedModels: [{ id: 'c9' }], customModelIds: ['c9'] }],
      defaultProviderId: ANTHROPIC.id,
    })
    await storeModelCatalog(
      ANTHROPIC.id,
      { endpoint: undefined, models: [{ id: 'm1' }], fetchedAt: 5 },
      ctx(),
    )
    await removeCustomModelId(ANTHROPIC.id, 'c9', ctx())
    expect(storedProvider(ANTHROPIC.id).cachedModels).toEqual([{ id: 'm1', listed: true }])

    await resetProfiles(shown(), ctx(), { table })

    expect(seededModels()).toEqual([
      ['Narrative', undefined],
      ['Fast tasks', undefined],
      ['Heavy reasoning', undefined],
    ])
  })

  it('takes the no-defaults path with no default provider', async () => {
    await seedRow({ providers: [ANTHROPIC], defaultProviderId: null })

    expect(await resetProfiles(shown(), ctx(), { table: TABLE })).toEqual({
      path: 'no-defaults',
      sourceType: null,
    })

    expect(await storedSeed()).toStrictEqual({
      profiles: [{ id: expect.stringMatching(PROF_ID), kind: 'narrative', name: 'Narrative' }],
      assignments: {},
    })
  })

  it('takes the no-defaults path for a default whose type has no entry, naming that type', async () => {
    await seedRow({ providers: [LOCAL], defaultProviderId: LOCAL.id })

    expect(await resetProfiles(shown(), ctx(), { table: TABLE })).toEqual({
      path: 'no-defaults',
      sourceType: 'openai-compatible',
    })

    expect(await storedSeed()).toStrictEqual({
      profiles: [{ id: expect.stringMatching(PROF_ID), kind: 'narrative', name: 'Narrative' }],
      assignments: {},
    })
  })

  it('takes the no-defaults path, without throwing, for a default naming a provider no longer stored', async () => {
    await seedRow({ providers: [ANTHROPIC], defaultProviderId: 'prov-gone' })

    expect(await resetProfiles(shown(), ctx(), { table: TABLE })).toEqual({
      path: 'no-defaults',
      sourceType: null,
    })

    expect((await storedSeed()).assignments).toEqual({})
  })

  it('refuses a default provider the row lost after the store read it, writing nothing', async () => {
    await seedRow({ providers: [ANTHROPIC, LOCAL], defaultProviderId: ANTHROPIC.id })
    t.sqlite.exec(`UPDATE app_settings SET providers = json_remove(providers, '$[0]')`)
    expect(storedProvider(ANTHROPIC.id).type).toBe('anthropic')
    const before = rawSeed()

    await expect(resetProfiles(shown(), ctx(), { table: TABLE })).rejects.toMatchObject({
      name: 'AppSettingsStaleReferenceError',
      missingProviderIds: [ANTHROPIC.id],
    })

    expect(rawSeed()).toEqual(before)
    expect(appSettingsStore.getAppSettings().providers.map((p) => p.id)).toEqual([LOCAL.id])
  })

  describe('a default the row changed after the store read it', () => {
    const LISTED = withFetchedList(ANTHROPIC, ALL_LISTED)

    it.each<[string, Partial<typeof appSettings.$inferInsert>, string]>([
      [
        'a default moved to another provider',
        { providers: [ANTHROPIC, LOCAL], defaultProviderId: ANTHROPIC.id },
        `UPDATE app_settings SET default_provider_id = '${LOCAL.id}'`,
      ],
      [
        'a default set where the store shows none',
        { providers: [ANTHROPIC], defaultProviderId: null },
        `UPDATE app_settings SET default_provider_id = '${ANTHROPIC.id}'`,
      ],
      [
        'a default cleared where the store shows one',
        { providers: [ANTHROPIC], defaultProviderId: ANTHROPIC.id },
        `UPDATE app_settings SET default_provider_id = NULL`,
      ],
      [
        "a default's provider stored where the store shows it gone",
        { providers: [ANTHROPIC], defaultProviderId: LOCAL.id },
        `UPDATE app_settings SET providers = json_insert(providers, '$[#]', json('${JSON.stringify(LOCAL)}'))`,
      ],
      [
        'a changed type on the default provider',
        { providers: [ANTHROPIC], defaultProviderId: ANTHROPIC.id },
        `UPDATE app_settings SET providers = json_set(providers, '$[0].type', 'openai')`,
      ],
      [
        "a listed id dropped from the default provider's list",
        { providers: [LISTED], defaultProviderId: ANTHROPIC.id },
        `UPDATE app_settings SET providers = json_remove(providers, '$[0].cachedModels[2]')`,
      ],
      [
        "a listed id on the default provider's list swapped for another",
        { providers: [LISTED], defaultProviderId: ANTHROPIC.id },
        `UPDATE app_settings SET providers = json_set(providers, '$[0].cachedModels[2].id', 'claude-other')`,
      ],
      [
        "a custom id added to the default provider's fetched list",
        { providers: [LISTED], defaultProviderId: ANTHROPIC.id },
        `UPDATE app_settings SET providers = json_set(providers, '$[0].customModelIds', json('["claude-custom"]'))`,
      ],
      [
        "the default provider's list no longer fetched",
        { providers: [LISTED], defaultProviderId: ANTHROPIC.id },
        `UPDATE app_settings SET providers = json_remove(providers, '$[0].cachedAt')`,
      ],
    ])('refuses %s, writing nothing', async (_label, row, change) => {
      await seedRow(row)
      t.sqlite.exec(change)
      const before = rawSeed()

      await expect(resetProfiles(shown(), ctx(), { table: TABLE })).rejects.toHaveProperty(
        'name',
        'AppSettingsStaleViewError',
      )

      expect(rawSeed()).toEqual(before)
    })

    it('reloads the store as it refuses, so the dialog reads the moved default', async () => {
      await seedRow({ providers: [ANTHROPIC, LOCAL], defaultProviderId: ANTHROPIC.id })
      t.sqlite.exec(`UPDATE app_settings SET default_provider_id = '${LOCAL.id}'`)

      await expect(resetProfiles(shown(), ctx(), { table: TABLE })).rejects.toThrow()

      expect(appSettingsStore.getAppSettings().defaultProviderId).toBe(LOCAL.id)
    })

    it("resets when only what the seed doesn't read changed, the list reordered among it", async () => {
      await seedRow({ providers: [LISTED], defaultProviderId: ANTHROPIC.id })
      t.sqlite.exec(
        `UPDATE app_settings SET providers = json_set(providers,
           '$[0].displayName', 'Renamed',
           '$[0].cachedModels', json('[{"id":"claude-heavy","listed":true},{"id":"claude-narrative","listed":true},{"id":"claude-fast","listed":true}]'))`,
      )

      expect(await resetProfiles(shown(), ctx(), { table: TABLE })).toEqual({
        path: 'defaults',
        sourceType: 'anthropic',
      })
      expect(seededModels()).toEqual(AS_WRITTEN)
    })
  })

  describe('a discard set the row changed after the confirm counted it', () => {
    const LATE: ModelProfile = { id: 'prof-late', kind: 'agent', name: 'Late' }

    it.each<[string, string, () => { profileIds: string[] }]>([
      [
        'a profile the confirm never counted',
        `UPDATE app_settings SET profiles = json_insert(profiles, '$[#]', json('${JSON.stringify(LATE)}'))`,
        () => ({ profileIds: [OLD_NARRATIVE.id, OLD_AGENT.id] }),
      ],
      [
        'a counted profile gone from the row',
        `UPDATE app_settings SET profiles = json_remove(profiles, '$[1]')`,
        () => ({ profileIds: [OLD_NARRATIVE.id, OLD_AGENT.id] }),
      ],
      [
        'a counted profile replaced by one the confirm never counted',
        `UPDATE app_settings SET profiles = json_set(profiles, '$[1]', json('${JSON.stringify(LATE)}'))`,
        () => ({ profileIds: [OLD_NARRATIVE.id, OLD_AGENT.id] }),
      ],
      [
        'a confirm that counted fewer profiles',
        'SELECT 1',
        () => ({ profileIds: [OLD_NARRATIVE.id] }),
      ],
      [
        'a confirm that counted a profile never stored',
        'SELECT 1',
        () => ({ profileIds: [OLD_NARRATIVE.id, OLD_AGENT.id, LATE.id] }),
      ],
    ])('refuses %s, writing nothing and reloading the store', async (_label, change, confirmed) => {
      await seedRow({ providers: [ANTHROPIC], defaultProviderId: ANTHROPIC.id })
      t.sqlite.exec(change)
      const before = rawSeed()

      await expect(resetProfiles(confirmed(), ctx(), { table: TABLE })).rejects.toMatchObject({
        name: 'AppSettingsStaleViewError',
        storeReloaded: true,
      })

      expect(rawSeed()).toEqual(before)
      const stored = (await storedSeed()).profiles.map((p) => p.id)
      expect(appSettingsStore.getAppSettings().profiles.map((p) => p.id)).toEqual(stored)
    })

    it('resets whatever order the counted ids come in', async () => {
      await seedRow({ providers: [ANTHROPIC], defaultProviderId: ANTHROPIC.id })

      await resetProfiles({ profileIds: [OLD_AGENT.id, OLD_NARRATIVE.id] }, ctx(), { table: TABLE })

      expect(seededModels()).toEqual(AS_WRITTEN)
    })
  })

  it('throws the stale-store error when the re-read fails, the seed on disk', async () => {
    await seedRow({ providers: [ANTHROPIC], defaultProviderId: ANTHROPIC.id })
    // The re-read fails while the seed still lands: the schema rejects this density.
    t.sqlite.exec(`UPDATE app_settings SET appearance = json('{"density":"x"}')`)

    await expect(resetProfiles(shown(), ctx(), { table: TABLE })).rejects.toHaveProperty(
      'name',
      'AppSettingsStaleStoreError',
    )

    expect((await storedSeed()).profiles.map((p) => p.name)).toEqual([
      'Narrative',
      'Fast tasks',
      'Heavy reasoning',
    ])
  })
})

describe('the fetched-list predicate through the writers', () => {
  const LISTED_FETCH = { endpoint: 'http://x/v1', models: [{ id: 'listed-1' }], fetchedAt: 7 }
  const local = () => storedProvider(LOCAL.id)

  beforeEach(async () => {
    await seedRow({
      providers: [{ ...LOCAL, customModelIds: ['c-1'], cachedModels: [{ id: 'c-1' }] }],
      defaultProviderId: LOCAL.id,
    })
  })

  it('holds after a storeModelCatalog that lands a list naming a non-custom id', async () => {
    expect(hasFetchedModelList(local())).toBe(false)

    expect(await storeModelCatalog(LOCAL.id, LISTED_FETCH, ctx())).toBe('landed')

    expect(hasFetchedModelList(local())).toBe(true)
  })

  it("fails after a fetch that lists nothing, which sets cachedAt and keeps the custom id's entry", async () => {
    expect(await storeModelCatalog(LOCAL.id, { ...LISTED_FETCH, models: [] }, ctx())).toBe('landed')

    expect(local().cachedAt).toBe(7)
    expect(local().cachedModels).toEqual([{ id: 'c-1' }])
    expect(hasFetchedModelList(local())).toBe(false)
  })

  it('fails after Clear model cache, and still after a probed dimension follows it', async () => {
    await storeModelCatalog(LOCAL.id, LISTED_FETCH, ctx())
    await clearModelCache(LOCAL.id, ctx())
    expect(hasFetchedModelList(local())).toBe(false)

    expect(
      await recordProviderEmbeddingDim(
        { providerId: LOCAL.id, modelId: 'embed-1', embeddingDim: 256, endpoint: 'http://x/v1' },
        ctx(),
      ),
    ).toBe('landed')

    expect(local().cachedModels).toEqual([
      { id: 'embed-1', capabilities: { embedding: true, embeddingDim: 256 } },
    ])
    expect(local().cachedAt).toBeUndefined()
    expect(hasFetchedModelList(local())).toBe(false)
  })

  it('fails again after an endpoint wipe through updateProvider', async () => {
    await storeModelCatalog(LOCAL.id, LISTED_FETCH, ctx())
    expect(hasFetchedModelList(local())).toBe(true)

    await updateProvider(LOCAL.id, { set: { endpoint: 'http://y/v1' } }, ctx())

    expect(local().cachedAt).toBeUndefined()
    expect(hasFetchedModelList(local())).toBe(false)
  })
})
