import { eq } from 'drizzle-orm'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import {
  branchEraFlips,
  branches,
  chapters,
  characterRelationships,
  entities,
  happeningAwareness,
  happeningInvolvements,
  happenings,
  lore,
  storyDefinitionSchema,
  storyEntries,
  storySettingsSchema,
  stories,
  threads,
  translations,
  type CloseReport,
  type NewChapter,
  type StoryDefinition,
  type StoryMode,
  type StorySettings,
} from '@/lib/db'
import { createTestDb } from '@/lib/db/__tests__/test-db'
import {
  chaptersStore,
  characterRelationshipsStore,
  currentStoryStore,
  entitiesStore,
  entriesStore,
  eraFlipsStore,
  happeningAwarenessStore,
  happeningInvolvementsStore,
  happeningsStore,
  loreStore,
  resetAllStores,
  storiesStore,
  threadsStore,
  translationsStore,
} from '@/lib/stores'

import { loadOpenStory } from './operational'

const STORY_DEFINITION = storyDefinitionSchema.parse({
  mode: 'adventure',
  narration: 'first',
  genre: { label: 'Fantasy', promptBody: 'high fantasy' },
  tone: { label: 'Wry', promptBody: 'wry' },
  setting: 'A keep on a hill.',
  calendarSystemId: 'gregorian',
  worldTimeOrigin: { year: 0 },
})
const STORY_SETTINGS = storySettingsSchema.parse({
  classifierCadence: 8,
  classifierContextEntries: 4,
  piggybackMode: 'off',
  embeddingBackend: 'local',
  embedding_model_id: 'm',
  retrievalBudgets: { entities: 1, lore: 1, happenings: 1, threads: 1, chapters: 1 },
  keywordRetrieval: {
    mode: 'boost',
    budgetShare: 0.5,
    scanEntries: 1,
    cascade: false,
    cascadeMaxDepth: 2,
  },
  composerModesEnabled: true,
  composerWrapPov: 'first',
  suggestionsEnabled: false,
  suggestionCategories: [],
  translation: {
    enabled: false,
    targetLanguage: null,
    granularToggles: {
      narrative: false,
      entityNames: false,
      entityDescriptions: false,
      lore: false,
      threads: false,
      happenings: false,
      chapterMeta: false,
    },
  },
  models: {},
  activePackId: 'pack_bundled_default',
  packVariables: {},
})

async function setup() {
  const { db, runInTransaction } = await createTestDb()
  resetAllStores()
  return { db, ctx: { db, runInTransaction } }
}

describe('loadOpenStory', () => {
  beforeEach(() => {
    resetAllStores()
  })

  it('parses config, hydrates entries + entities + lore, and populates currentStoryStore', async () => {
    const { db, ctx } = await setup()
    await db.insert(stories).values({
      id: 'story_1',
      title: 'Aria',
      status: 'active',
      favorite: 0,
      createdAt: 1,
      updatedAt: 1,
      currentBranchId: 'br_1',
      definition: STORY_DEFINITION,
      settings: STORY_SETTINGS,
    })
    await db.insert(branches).values({ id: 'br_1', storyId: 'story_1', name: 'main', createdAt: 1 })
    await db.insert(storyEntries).values({
      id: 'e_1',
      branchId: 'br_1',
      position: 1,
      kind: 'opening',
      content: 'The keep looms over the valley.',
      createdAt: 1,
    })
    await db.insert(entities).values({
      id: 'char_1',
      branchId: 'br_1',
      kind: 'character',
      name: 'Aria',
      status: 'active',
      injectionMode: 'auto',
      createdAt: 1,
      updatedAt: 1,
    })
    await db.insert(lore).values({
      id: 'lore_1',
      branchId: 'br_1',
      title: 'The Veil',
      injectionMode: 'auto',
      createdAt: 1,
      updatedAt: 1,
    })
    await db
      .insert(branches)
      .values({ id: 'br_2', storyId: 'story_1', name: 'branch-2', createdAt: 1 })
    await db.insert(lore).values({
      id: 'lore_2',
      branchId: 'br_2',
      title: 'Hidden Secrets',
      injectionMode: 'auto',
      createdAt: 1,
      updatedAt: 1,
    })
    await db.insert(threads).values({
      id: 'thread_1',
      branchId: 'br_1',
      title: 'Find the key',
      status: 'active',
      injectionMode: 'auto',
      createdAt: 1,
      updatedAt: 1,
    })
    await db.insert(happenings).values({
      id: 'hap_1',
      branchId: 'br_1',
      title: 'The gate falls',
      occurredAtEntryId: 'e_1',
      createdAt: 1,
      updatedAt: 1,
    })
    await db.insert(happeningInvolvements).values({
      id: 'hinv_1',
      branchId: 'br_1',
      happeningId: 'hap_1',
      entityId: 'char_1',
      role: 'witness',
    })
    await db.insert(happeningAwareness).values({
      id: 'haw_1',
      branchId: 'br_1',
      happeningId: 'hap_1',
      characterId: 'char_1',
      decayResistance: 0.5,
    })
    await db.insert(chapters).values({
      id: 'chap_1',
      branchId: 'br_1',
      sequenceNumber: 1,
      title: 'One',
      summary: 'The keep.',
      theme: 'arrival',
      keywords: [],
      startEntryId: 'e_1',
      endEntryId: 'e_1',
      tokenCount: 10,
      closedAt: 1,
      createdAt: 1,
      updatedAt: 1,
    })
    await db.insert(characterRelationships).values({
      id: 'rel_1',
      branchId: 'br_1',
      aId: 'char_1',
      bId: 'char_2',
      kind: 'ally',
      inverseKind: null,
      createdAt: 1,
      updatedAt: 1,
    })
    await db.insert(translations).values([
      {
        id: 'tr_1',
        branchId: 'br_1',
        targetKind: 'entity',
        targetId: 'char_1',
        field: 'name',
        language: 'de',
        translatedText: 'Kael',
        createdAt: 1,
        updatedAt: 1,
      },
      // Another branch's row: the read must filter by branch.
      {
        id: 'tr_2',
        branchId: 'br_2',
        targetKind: 'entity',
        targetId: 'char_1',
        field: 'name',
        language: 'de',
        translatedText: 'Kael',
        createdAt: 1,
        updatedAt: 1,
      },
    ])
    // An earlier open's badge: a load that parses takes it down.
    storiesStore.setOpenFailure({ storyId: 'story_1', kind: 'definition-corrupt' })

    // loadOpenStory's own reads: the join + 11 store reads = 12; more is an N+1 read.
    const selectSpy = vi.spyOn(ctx.db, 'select')

    const result = await loadOpenStory('br_1', ctx)

    expect(result).toEqual({ status: 'ok', storyId: 'story_1', branchId: 'br_1' })
    expect(selectSpy).toHaveBeenCalledTimes(12)

    const open = currentStoryStore.getCurrentStory()
    expect(open?.storyId).toBe('story_1')
    expect(open?.branchId).toBe('br_1')
    expect(open?.definition).toEqual(STORY_DEFINITION)
    expect(open?.settings).toEqual(STORY_SETTINGS)

    expect(entriesStore.getLoadedBranch()).toBe('br_1')
    expect([...entriesStore.getEntries('br_1').values()].map((e) => e.id)).toEqual(['e_1'])

    expect(entitiesStore.getLoadedBranch()).toBe('br_1')
    expect([...entitiesStore.getEntities('br_1').values()].map((e) => e.id)).toEqual(['char_1'])

    expect(loreStore.getLoadedBranch()).toBe('br_1')
    expect([...loreStore.getLore('br_1').values()].map((l) => l.id)).toEqual(['lore_1'])
    expect(loreStore.getById('br_1', 'lore_2')).toBeUndefined()

    expect(threadsStore.getLoadedBranch()).toBe('br_1')
    expect([...threadsStore.getThreads('br_1').values()].map((r) => r.id)).toEqual(['thread_1'])
    expect(happeningsStore.getLoadedBranch()).toBe('br_1')
    expect([...happeningsStore.getHappenings('br_1').values()].map((r) => r.id)).toEqual(['hap_1'])
    expect(happeningInvolvementsStore.getByHappening('br_1', 'hap_1').map((r) => r.id)).toEqual([
      'hinv_1',
    ])
    expect(happeningAwarenessStore.getByHappening('br_1', 'hap_1').map((r) => r.id)).toEqual([
      'haw_1',
    ])
    expect(chaptersStore.getLoadedBranch()).toBe('br_1')
    expect([...chaptersStore.getChapters('br_1').values()].map((r) => r.id)).toEqual(['chap_1'])

    expect(characterRelationshipsStore.getLoadedBranch()).toBe('br_1')
    expect(characterRelationshipsStore.getRelationships('char_1', 'br_1')).toEqual([
      { rowId: 'rel_1', otherId: 'char_2', selfToOther: 'ally', otherToSelf: null },
    ])

    expect(translationsStore.getLoadedBranch()).toBe('br_1')
    expect([...translationsStore.getTranslations('br_1').values()].map((r) => r.id)).toEqual([
      'tr_1',
    ])

    expect(storiesStore.getStories().openFailures.story_1).toBeUndefined()
  })

  it("hydrates the opened branch's era flips and none of another branch's", async () => {
    const { db, ctx } = await setup()
    await db.insert(stories).values({
      id: 'story_1',
      title: 'Aria',
      status: 'active',
      favorite: 0,
      createdAt: 1,
      updatedAt: 1,
      currentBranchId: 'br_1',
      definition: STORY_DEFINITION,
      settings: STORY_SETTINGS,
    })
    await db.insert(branches).values([
      { id: 'br_1', storyId: 'story_1', name: 'main', createdAt: 1 },
      { id: 'br_2', storyId: 'story_1', name: 'branch-2', createdAt: 1 },
    ])
    // ef_1 repeats on br_2 under another name, so a row read from the wrong branch shows.
    await db.insert(branchEraFlips).values([
      { id: 'ef_1', branchId: 'br_1', atWorldtime: 1000, eraName: 'Age of Ash', createdAt: 1 },
      { id: 'ef_2', branchId: 'br_1', atWorldtime: 5000, eraName: 'Age of Storms', createdAt: 1 },
      { id: 'ef_1', branchId: 'br_2', atWorldtime: 1000, eraName: 'Age of Ice', createdAt: 1 },
      { id: 'ef_3', branchId: 'br_2', atWorldtime: 2000, eraName: 'Age of Mist', createdAt: 1 },
    ])

    expect(await loadOpenStory('br_1', ctx)).toEqual({
      status: 'ok',
      storyId: 'story_1',
      branchId: 'br_1',
    })

    expect(eraFlipsStore.getLoadedBranch()).toBe('br_1')
    const held = [...eraFlipsStore.getEraFlips('br_1').values()]
      .map(({ id, branchId, eraName }) => ({ id, branchId, eraName }))
      .sort((a, b) => a.id.localeCompare(b.id))
    expect(held).toEqual([
      { id: 'ef_1', branchId: 'br_1', eraName: 'Age of Ash' },
      { id: 'ef_2', branchId: 'br_1', eraName: 'Age of Storms' },
    ])
  })

  it('publishes nothing when the open goes stale after the era-flips read', async () => {
    const { db, ctx } = await setup()
    await db.insert(stories).values({
      id: 'story_1',
      title: 'Aria',
      status: 'active',
      favorite: 0,
      createdAt: 1,
      updatedAt: 1,
      currentBranchId: 'br_1',
      definition: STORY_DEFINITION,
      settings: STORY_SETTINGS,
    })
    await db.insert(branches).values({ id: 'br_1', storyId: 'story_1', name: 'main', createdAt: 1 })
    await db.insert(branchEraFlips).values({
      id: 'ef_1',
      branchId: 'br_1',
      atWorldtime: 1000,
      eraName: 'Age of Ash',
      createdAt: 1,
    })
    // One check after the join and one after each of the eleven reads: the twelfth follows the
    // era-flips read, the last before anything is hydrated.
    let checks = 0

    const result = await loadOpenStory('br_1', ctx, () => ++checks < 12)

    expect(result).toEqual({ status: 'cancelled' })
    expect(checks).toBe(12)
    expect(currentStoryStore.getCurrentStory()).toBeNull()
    expect(eraFlipsStore.getLoadedBranch()).toBeNull()
    expect(entriesStore.getLoadedBranch()).toBeNull()
  })

  // C4: the report stays out of the store; the flag is a boolean, never SQLite's 0 or 1.
  it('hydrates each chapter without its report, flagging whether it has one', async () => {
    const { db, ctx } = await setup()
    await db.insert(stories).values({
      id: 'story_1',
      title: 'Aria',
      status: 'active',
      favorite: 0,
      createdAt: 1,
      updatedAt: 1,
      currentBranchId: 'br_1',
      definition: STORY_DEFINITION,
      settings: STORY_SETTINGS,
    })
    await db.insert(branches).values({ id: 'br_1', storyId: 'story_1', name: 'main', createdAt: 1 })
    const chapter = (id: string, sequenceNumber: number): NewChapter => ({
      id,
      branchId: 'br_1',
      sequenceNumber,
      title: `Chapter ${sequenceNumber}`,
      summary: 'The keep.',
      theme: 'arrival',
      startEntryId: `e_${sequenceNumber}`,
      endEntryId: `e_${sequenceNumber}`,
      tokenCount: 10,
      closedAt: 1,
      createdAt: 1,
      updatedAt: 1,
    })
    await db.insert(chapters).values([
      {
        ...chapter('chap_1', 1),
        closeReport: { version: 1, actionId: 'act_1', calls: [], stopped: [], noToolCalls: true },
      },
      chapter('chap_2', 2),
      // No writer stores these; the report schema refuses a report without its action.
      ...[{ actionId: 7 }, { actionId: { id: 'act_4' } }, {}].map((report, i) => ({
        ...chapter(`chap_${i + 3}`, i + 3),
        closeReport: { version: 1, calls: [], ...report } as unknown as CloseReport,
      })),
    ])

    expect(await loadOpenStory('br_1', ctx)).toEqual({
      status: 'ok',
      storyId: 'story_1',
      branchId: 'br_1',
    })

    for (const [id, hasCloseReport, actionId] of [
      ['chap_1', true, 'act_1'],
      ['chap_2', false, null],
      ['chap_3', false, null],
      ['chap_4', false, null],
      ['chap_5', false, null],
    ] as const) {
      const stored = chaptersStore.getById('br_1', id)
      expect(stored).toBeDefined()
      const { hasCloseReport: flag, closeReportActionId, ...storeRest } = stored!
      const [row] = await db.select().from(chapters).where(eq(chapters.id, id))
      const { closeReport: _closeReport, ...dbRest } = row!
      expect(storeRest).toEqual(dbRest)
      expect(flag).toBe(hasCloseReport)
      expect(closeReportActionId).toBe(actionId)
    }
  })

  it('badges the story and skips population when the definition fails to parse', async () => {
    const { db, ctx } = await setup()
    await db.insert(stories).values({
      id: 'story_bad',
      title: 'Broken',
      status: 'active',
      favorite: 0,
      createdAt: 1,
      updatedAt: 1,
      currentBranchId: 'br_bad',
      // Missing `mode` (and the rest of the required shape) — fails
      // storyDefinitionSchema.parse, simulating on-disk JSON corruption.
      definition: { narration: 'third' } as unknown as StoryDefinition,
    })
    await db
      .insert(branches)
      .values({ id: 'br_bad', storyId: 'story_bad', name: 'main', createdAt: 1 })

    const result = await loadOpenStory('br_bad', ctx)

    expect(result).toEqual({ status: 'failed', kind: 'definition-corrupt' })
    expect(storiesStore.getStories().openFailures.story_bad).toBe('definition-corrupt')
    expect(currentStoryStore.getCurrentStory()).toBeNull()
    expect(entriesStore.getLoadedBranch()).toBeNull()
    expect(entitiesStore.getLoadedBranch()).toBeNull()
  })

  it('badges the story and skips population when the settings fail to parse', async () => {
    const { db, ctx } = await setup()
    await db.insert(stories).values({
      id: 'story_bad_settings',
      title: 'Broken settings',
      status: 'active',
      favorite: 0,
      createdAt: 1,
      updatedAt: 1,
      currentBranchId: 'br_bad_settings',
      definition: STORY_DEFINITION,
      // Valid definition, but settings omits every required field — fails
      // storySettingsSchema.parse while the definition parse succeeds.
      settings: {} as unknown as StorySettings,
    })
    await db.insert(branches).values({
      id: 'br_bad_settings',
      storyId: 'story_bad_settings',
      name: 'main',
      createdAt: 1,
    })

    const result = await loadOpenStory('br_bad_settings', ctx)

    expect(result).toEqual({ status: 'failed', kind: 'settings-corrupt' })
    expect(storiesStore.getStories().openFailures.story_bad_settings).toBe('settings-corrupt')
    expect(currentStoryStore.getCurrentStory()).toBeNull()
    expect(entriesStore.getLoadedBranch()).toBeNull()
    expect(entitiesStore.getLoadedBranch()).toBeNull()
  })

  it('returns no-story when the branch has no matching story', async () => {
    const { ctx } = await setup()
    const result = await loadOpenStory('br_missing', ctx)
    expect(result).toEqual({ status: 'no-story' })
  })
})

// A save publishes to the open story as it lands, which can be while the branch is being read.
describe('loadOpenStory over the open story', () => {
  const settingsAt = (classifierCadence: number): StorySettings => ({
    ...STORY_SETTINGS,
    classifierCadence,
  })
  const definitionAt = (mode: StoryMode): StoryDefinition => ({ ...STORY_DEFINITION, mode })
  const holding = (storyId: string, cadence: number, mode: StoryMode = 'adventure') => ({
    storyId,
    branchId: 'br_old',
    definition: definitionAt(mode),
    settings: settingsAt(cadence),
  })
  const saveLands = (cadence: number) =>
    currentStoryStore.set({
      ...currentStoryStore.getCurrentStory()!,
      settings: settingsAt(cadence),
    })
  const definitionSaveLands = (mode: StoryMode) =>
    currentStoryStore.set({
      ...currentStoryStore.getCurrentStory()!,
      definition: definitionAt(mode),
    })

  // `during` runs at the check after the entries read, so the settings are already read.
  async function load(during: () => void = () => {}, held: ReturnType<typeof holding>) {
    const { db, ctx } = await setup()
    currentStoryStore.open(held)
    await db.insert(stories).values({
      id: 'story_1',
      title: 'Aria',
      createdAt: 1,
      updatedAt: 1,
      definition: STORY_DEFINITION,
      settings: settingsAt(8),
    })
    await db.insert(branches).values({ id: 'br_1', storyId: 'story_1', name: 'main', createdAt: 1 })
    let checks = 0
    const result = await loadOpenStory('br_1', ctx, () => {
      if (++checks === 2) during()
      return true
    })
    expect(result).toMatchObject({ status: 'ok' })
    return currentStoryStore.getCurrentStory()
  }

  it('keeps the settings a save published during the read', async () => {
    const open = await load(() => saveLands(3), holding('story_1', 8))
    expect(open).toMatchObject({ branchId: 'br_1', settings: { classifierCadence: 3 } })
  })

  it('reads the stored settings over an open story that no save touched', async () => {
    const open = await load(undefined, holding('story_1', 5))
    expect(open?.settings.classifierCadence).toBe(8)
  })

  it("takes nothing from another story's save during the read", async () => {
    const open = await load(() => saveLands(3), holding('story_2', 5))
    expect(open).toMatchObject({ storyId: 'story_1', settings: { classifierCadence: 8 } })
  })

  it('keeps the definition a save published during the read, beside the settings it read', async () => {
    const open = await load(() => definitionSaveLands('creative'), holding('story_1', 5))
    expect(open).toMatchObject({
      branchId: 'br_1',
      definition: { mode: 'creative' },
      settings: { classifierCadence: 8 },
    })
  })

  it('reads the stored definition when a save handed over the settings alone', async () => {
    const open = await load(() => saveLands(3), holding('story_1', 8, 'creative'))
    expect(open).toMatchObject({
      definition: { mode: 'adventure' },
      settings: { classifierCadence: 3 },
    })
  })

  it('reads the stored definition over an open story that no save touched', async () => {
    const open = await load(undefined, holding('story_1', 8, 'creative'))
    expect(open?.definition.mode).toBe('adventure')
  })

  it("takes no definition from another story's save during the read", async () => {
    const open = await load(() => definitionSaveLands('creative'), holding('story_2', 8))
    expect(open).toMatchObject({ storyId: 'story_1', definition: { mode: 'adventure' } })
  })
})
