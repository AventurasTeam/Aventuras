import { eq } from 'drizzle-orm'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

import {
  promptEstimateOf,
  type PromptSectionsInput,
  type streamText,
  type StreamTextOptions,
  type StreamTextResult,
} from '@/lib/ai'
import {
  branches,
  chapters,
  DEFAULT_SUGGESTION_CATEGORIES,
  emptyEntityState,
  entities,
  happeningAwareness,
  happenings,
  lore,
  STORY_SETTINGS_DEFAULTS,
  threads,
  type EntryMetadata,
  type StoryDefinition,
  type StoryEntry,
  type StorySettings,
} from '@/lib/db'
import { logger } from '@/lib/diagnostics'
import { makeEntity, makeLore } from '@/lib/list-modules/__tests__/fixtures'
import { renderTemplate, TEMPLATE_IDS, variableNamesForTemplate } from '@/lib/prompts'
import {
  happeningRenderedText,
  RANKER_DEFAULTS,
  readStructuralFloor,
  tokenCost,
} from '@/lib/retrieval'
import { retrievalSuccess } from '@/lib/retrieval/__tests__/outcome'
import { queryAllOf } from '@/lib/retrieval/__tests__/query-all'
import {
  currentStoryStore,
  entitiesStore,
  entriesStore,
  loreStore,
  resetAllStores,
  threadsStore,
} from '@/lib/stores'
import { countTokens } from '@/lib/tokens'

import { createPhaseDb, hydrateEntries, type PhaseDb } from './__tests__/phase-db'
import { RETRIEVAL_INTERMEDIATE_KEY } from './intermediates'
import {
  estimateNarrativeBaseline,
  narrativeBaselinePrompt,
  readBranchRowCosts,
  type BaselineReadCtx,
} from './narrative-baseline'
import { ensurePerTurnPipelineRegistered, PER_TURN_KIND } from './per-turn'
import { phaseContextFor } from '../__tests__/phase-context'
import { getPipeline } from '../authoring/registry'

const { streamTextMock } = vi.hoisted(() => ({
  streamTextMock: vi.fn<(...args: Parameters<typeof streamText>) => StreamTextResult>(),
}))

vi.mock('@/lib/ai', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  streamText: streamTextMock,
}))

// Pass-through, so one case can make a single render throw.
vi.mock('@/lib/prompts', async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>()
  return { ...actual, renderTemplate: vi.fn(actual.renderTemplate as typeof renderTemplate) }
})

// Pass-through, so one case can make the encoder fail.
vi.mock('@/lib/tokens', async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>()
  return { ...actual, countTokens: vi.fn(actual.countTokens as typeof countTokens) }
})

const STORY = 's1'
const BRANCH = 'b1'
const OPENING_ONLY = 'b2'
const NO_ENTRIES = 'b-other'
const SIBLING = 'b-sibling'
const AWAY = 'b-away'

const uuid = (n: number): string => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
const KAEL = `char_${uuid(1)}`
const IVES = `char_${uuid(2)}`
const MAREN = `char_${uuid(3)}`
const CIRCLE = `fact_${uuid(4)}`
const LANTERN = `item_${uuid(5)}`
const KEY = `item_${uuid(6)}`
const KEEP = `loc_${uuid(7)}`
const GATEHOUSE = `loc_${uuid(8)}`
const CHAPEL = `loc_${uuid(9)}`
const CHAPTER = `chap_${uuid(10)}`
const ROOK = `char_${uuid(17)}`
const PIKE = `char_${uuid(18)}`

const WORLD = [
  makeEntity({
    id: KAEL,
    branchId: BRANCH,
    kind: 'character',
    name: 'Kael',
    description: 'A ferryman who reads the tide better than any chart.',
    isLead: 1,
    state: {
      ...emptyEntityState('character'),
      visual: { attire: 'an oilskin coat, patched at both elbows' },
      drives: ['keep the crossing open'],
      faction_id: CIRCLE,
      inventory: [LANTERN],
    },
  }),
  makeEntity({
    id: IVES,
    branchId: BRANCH,
    kind: 'character',
    name: 'Ives',
    description: 'The youngest of the gate wardens, and the only one awake.',
  }),
  makeEntity({
    id: MAREN,
    branchId: BRANCH,
    kind: 'character',
    name: 'Old Maren',
    description: 'She kept the ferry before Kael and never forgave the bridge.',
    injectionMode: 'always',
  }),
  makeEntity({
    id: CIRCLE,
    branchId: BRANCH,
    kind: 'faction',
    name: 'The Ashen Circle',
    description: 'Ferrymen, lamplighters and smugglers who pay each other in favours.',
    state: { standing: 'tolerated by the keep', agenda: ['hold the river at night'] },
  }),
  makeEntity({
    id: LANTERN,
    branchId: BRANCH,
    kind: 'item',
    name: 'Brass lantern',
    description: 'Its shutter closes without a sound.',
    state: { at_location_id: null, condition: 'half full of oil' },
  }),
  makeEntity({
    id: KEY,
    branchId: BRANCH,
    kind: 'item',
    name: 'Winch key',
    description: 'Cold iron, as long as a forearm.',
    state: { at_location_id: GATEHOUSE },
  }),
  makeEntity({
    id: KEEP,
    branchId: BRANCH,
    kind: 'location',
    name: 'Harrow Keep',
    description: 'A river fort older than the kingdom that claims it.',
    state: { parent_location_id: null },
  }),
  makeEntity({
    id: GATEHOUSE,
    branchId: BRANCH,
    kind: 'location',
    name: 'The Gatehouse',
    description: 'Two rooms over the water gate, one of them locked.',
    state: { parent_location_id: KEEP, condition: 'the winch chain hangs loose' },
  }),
  makeEntity({
    id: CHAPEL,
    branchId: BRANCH,
    kind: 'location',
    name: 'The Drowned Chapel',
    description: 'Everyone has heard its bell and nobody can say where it stands.',
    state: { parent_location_id: null, unplaced: true },
  }),
]

const LORE = [
  makeLore({
    id: `lore_${uuid(11)}`,
    branchId: BRANCH,
    title: 'The night toll',
    body: 'Whoever crosses after dark pays the river first and the keep second.',
    injectionMode: 'always',
  }),
  makeLore({
    id: `lore_${uuid(12)}`,
    branchId: BRANCH,
    title: 'The salt tax',
    body: 'It was raised twice in one winter, and the granary burned after the second.',
  }),
]

const threadRow = (n: number, title: string, description: string) => ({
  id: `thr_${uuid(n)}`,
  branchId: BRANCH,
  title,
  description,
  createdAt: 1,
  updatedAt: 1,
})

const THREADS = [
  {
    ...threadRow(13, 'Who rang the bell', 'Two strokes before dawn, and the rope was dry.'),
    status: 'active' as const,
    injectionMode: 'auto' as const,
  },
  {
    ...threadRow(14, 'The unpaid toll', 'Kael still owes the river for the last crossing.'),
    status: 'pending' as const,
    injectionMode: 'always' as const,
  },
  {
    ...threadRow(15, 'The missing oar', 'It turned up in the granary, split down the grain.'),
    status: 'resolved' as const,
    injectionMode: 'auto' as const,
  },
]

const WATCH = {
  id: `hap_${uuid(16)}`,
  title: 'A boat passed with no lamp',
  description: 'It took the narrow channel at half tide and never touched the sides.',
}

// A branch whose lead is away from its scene, and alone saw what happened.
const AWAY_CAST = [
  makeEntity({ id: ROOK, branchId: AWAY, kind: 'character', name: 'Rook', isLead: 1 }),
  makeEntity({ id: PIKE, branchId: AWAY, kind: 'character', name: 'Pike' }),
]
const WRECK = {
  id: `hap_${uuid(19)}`,
  title: 'The barge broke up on the weir',
  description: 'Its cargo of salt was gone by morning.',
}

const scene = (worldTime: number): EntryMetadata => ({
  sceneEntities: [KAEL, IVES],
  currentLocationId: GATEHOUSE,
  worldTime,
})

function entry(
  position: number,
  kind: StoryEntry['kind'],
  content: string,
  over: Partial<StoryEntry> = {},
): StoryEntry {
  return {
    id: `entry_${position}`,
    branchId: BRANCH,
    position,
    kind,
    content,
    contentTokens: null,
    chapterId: null,
    metadata: null,
    createdAt: position,
    ...over,
  }
}

const closed = (worldTime: number, contentTokens: number): Partial<StoryEntry> => ({
  chapterId: CHAPTER,
  contentTokens,
  metadata: scene(worldTime),
})
// Stamped with the lead, where the closed turns are not, so the history carries a lead mark.
const open = (worldTime: number, contentTokens: number | null): Partial<StoryEntry> => ({
  contentTokens,
  metadata: { ...scene(worldTime), leadId: KAEL },
})

// No stored count here is what an encode of its prose gives, so encoding it instead shows.
const ENTRIES: StoryEntry[] = [
  entry(
    1,
    'opening',
    'The bell at Harrow Keep rang twice before dawn, and nobody in the yard would say who rang it.',
    closed(0, 131),
  ),
  entry(2, 'user_action', 'I ask the porter which gate was opened in the night.', closed(0, 57)),
  entry(
    3,
    'ai_reply',
    'The porter studied his boots. "The water gate," he said at last. "And from the inside."',
    closed(600, 149),
  ),
  entry(4, 'user_action', 'I climb to the gatehouse and look at the winch.', open(600, 43)),
  entry(
    5,
    'ai_reply',
    'The chain had been let out in a hurry. Ives stood over it with a rag in his hand, not wiping.',
    open(1200, null),
  ),
  entry(6, 'user_action', 'I lift the lantern and ask him what he saw.', open(1200, 61)),
  entry(
    7,
    'ai_reply',
    'He looked at the light, then past it. "A boat with no lamp," he said. "It knew the channel."',
    open(1500, 173),
  ),
  entry(8, 'user_action', 'I tell him to bring the winch key and follow me.', open(1500, 71)),
]
const CLOSED_PROSE = ENTRIES[1].content
const FIRST_OPEN_PROSE = ENTRIES[3].content

const DEFINITION: StoryDefinition = {
  mode: 'adventure',
  narration: 'second',
  genre: {
    label: 'Low fantasy',
    promptBody: 'Small magics, long winters, debts that outlive men.',
  },
  tone: { label: 'Wary', promptBody: 'Dry, patient, slow to explain itself.' },
  setting: 'A river fort at the edge of a kingdom that has stopped paying its garrison.',
  calendarSystemId: 'earth-gregorian',
  worldTimeOrigin: { year: 1247, month: 11, day: 2, hour: 5, minute: 0, second: 0 },
}

const SETTINGS: StorySettings = {
  ...STORY_SETTINGS_DEFAULTS,
  partialChapterBuffer: 3,
  protectedBuffer: 7,
  suggestionsEnabled: true,
  suggestionCategories: [...DEFAULT_SUGGESTION_CATEGORIES.adventure],
}

const FLOOR_TEXT = [
  '# In scene',
  'Faction: The Ashen Circle',
  'Holds:',
  '# Current location',
  'Here:',
  'Harrow Keep',
  'Unplaced:',
  'Old Maren (not in the scene)',
  'The night toll',
  'Who rang the bell',
  'The unpaid toll (pending)',
]
const NOT_RANKED = ['The salt tax', 'The missing oar', 'A Bell Before Dawn']

let phaseDb: PhaseDb

beforeAll(async () => {
  phaseDb = await createPhaseDb()
  const { db } = phaseDb
  await db.insert(branches).values([
    { id: SIBLING, storyId: STORY, name: 'A road not taken', createdAt: 1 },
    { id: AWAY, storyId: STORY, name: 'Down the river', createdAt: 1 },
  ])
  // A place only the sibling knows: read by mistake, it would join the location map.
  await db.insert(entities).values([
    ...WORLD,
    makeEntity({
      id: `loc_${uuid(16)}`,
      branchId: SIBLING,
      kind: 'location',
      name: 'The Tidemill',
      state: { parent_location_id: null },
    }),
  ])
  await db.insert(lore).values(LORE)
  await db.insert(threads).values(THREADS)
  await db.insert(happenings).values({ ...WATCH, branchId: BRANCH, createdAt: 1, updatedAt: 1 })
  await db.insert(happeningAwareness).values({
    id: 'haw_1',
    branchId: BRANCH,
    happeningId: WATCH.id,
    characterId: IVES,
    source: 'stood the watch',
  })
  await db.insert(entities).values(AWAY_CAST)
  await db.insert(happenings).values({ ...WRECK, branchId: AWAY, createdAt: 1, updatedAt: 1 })
  await db.insert(happeningAwareness).values({
    id: 'haw_2',
    branchId: AWAY,
    happeningId: WRECK.id,
    characterId: ROOK,
    source: 'saw it from the bank',
  })
  hydrateEntries(phaseDb, AWAY, [
    entry(1, 'opening', 'Pike waited alone at the landing.', {
      branchId: AWAY,
      metadata: { sceneEntities: [PIKE], currentLocationId: null, worldTime: 0 },
    }),
  ])
  await db.insert(chapters).values({
    id: CHAPTER,
    branchId: BRANCH,
    sequenceNumber: 1,
    title: 'A Bell Before Dawn',
    summary: 'Someone inside the keep opened the water gate, and the porter knew it.',
    theme: 'trust',
    startEntryId: 'entry_1',
    endEntryId: 'entry_3',
    tokenCount: 337,
    closedAt: 1,
    createdAt: 1,
    updatedAt: 1,
  })
  hydrateEntries(phaseDb, BRANCH, ENTRIES)
  hydrateEntries(phaseDb, OPENING_ONLY, [
    entry(1, 'opening', 'Snow had closed the pass by the time the letter came.', {
      branchId: OPENING_ONLY,
      contentTokens: 23,
    }),
  ])
})

beforeEach(() => {
  resetAllStores()
  streamTextMock
    .mockReset()
    .mockReturnValue({ ok: false, kind: 'no-model-selected', target: 'narrative' })
})

afterEach(() => {
  vi.restoreAllMocks()
})

afterAll(() => {
  phaseDb.sqlite.close()
})

const readCtx = (): BaselineReadCtx => ({ db: phaseDb.db, queryAll: queryAllOf(phaseDb.sqlite) })

const estimate = (over: Partial<StorySettings> = {}, branchId = BRANCH) =>
  estimateNarrativeBaseline(readCtx(), {
    branchId,
    definition: DEFINITION,
    settings: { ...SETTINGS, ...over },
  })

/** The rows a turn reads, as opening the story puts them in the stores. */
async function openStory(settings: StorySettings) {
  const rows = await phaseDb.db.select().from(entities).where(eq(entities.branchId, BRANCH))
  currentStoryStore.set({ storyId: STORY, branchId: BRANCH, definition: DEFINITION, settings })
  entriesStore.hydrate(BRANCH, ENTRIES)
  entitiesStore.hydrate(BRANCH, rows)
  return rows
}

/** What a turn's narrative phase hands streamText when its retrieval seats only the floor. */
async function narrativeCallOf(settings: StorySettings): Promise<StreamTextOptions> {
  const storeEntities = await openStory(settings)
  const { floor } = await readStructuralFloor(readCtx().queryAll, {
    branchId: BRANCH,
    storeEntities,
    sceneEntityIds: [KAEL, IVES],
    currentLocationId: GATEHOUSE,
  })
  ensurePerTurnPipelineRegistered()
  const phase = getPipeline(PER_TURN_KIND).phases.find((node) => node.name === 'narrative')
  if (!phase || !('run' in phase)) throw new Error('expected a single-run narrative phase node')
  const gen = phase.run(
    phaseContextFor({
      db: phaseDb.db,
      runInTransaction: phaseDb.runInTransaction,
      storyId: STORY,
      branchId: BRANCH,
      intermediates: { [RETRIEVAL_INTERMEDIATE_KEY]: retrievalSuccess({ floor }) },
    }),
  )
  let next = await gen.next()
  while (!next.done) next = await gen.next()
  expect(streamTextMock).toHaveBeenCalledTimes(1)
  return streamTextMock.mock.calls[0][1]
}

// The blank render's timing is the one part of a call's sections that two renders can't share.
const untimed = (sections: PromptSectionsInput | undefined) => ({
  ...sections,
  history: { ...sections?.history, renderMs: 0 },
})

// A flag per-turn.ts gates on a setting shows here only in a case that turns it on.
const CASES: [name: string, over: Partial<StorySettings>, spills: boolean][] = [
  ['with piggyback on', { piggybackMode: 'on' }, true],
  ['with piggyback off', { piggybackMode: 'off' }, true],
  ['with suggestions off', { piggybackMode: 'on', suggestionsEnabled: false }, true],
  ['in full mode', { piggybackMode: 'on', fullChapterInBuffer: true, protectedBuffer: 2 }, false],
]

describe('narrativeBaselinePrompt', () => {
  it.each(CASES)("is the turn's own narrative call %s", async (_name, over, spills) => {
    const settings = { ...SETTINGS, ...over }
    const real = await narrativeCallOf(settings)
    resetAllStores()

    expect(real.prompt.system).toContain('plays Kael')
    for (const text of FLOOR_TEXT) expect(real.prompt.user).toContain(text)
    for (const text of NOT_RANKED) expect(real.prompt.user).not.toContain(text)
    expect(real.prompt.user).toContain(FIRST_OPEN_PROSE)
    expect(real.prompt.user.includes(CLOSED_PROSE)).toBe(spills)
    expect(real.prompt.user.includes('<state>')).toBe(over.piggybackMode === 'on')
    expect(real.prompt.user.includes('<suggestions>')).toBe(
      over.piggybackMode === 'on' && over.suggestionsEnabled !== false,
    )

    const baseline = await narrativeBaselinePrompt(readCtx(), {
      branchId: BRANCH,
      definition: DEFINITION,
      settings,
    })
    expect(baseline.prompt).toEqual(real.prompt)
    expect(untimed(baseline.sections)).toEqual(untimed(real.sections))

    expect(await estimate(over)).toEqual({
      status: 'ok',
      baselineTokens: promptEstimateOf(real.prompt, real.sections),
      bufferTokens: real.sections?.history?.prose.tokens,
    })
  })

  // A key no template reads yet changes no prompt, so the cases above can't see it.
  it('renders with exactly the variables its template lists, the blank render included', async () => {
    vi.mocked(renderTemplate).mockClear()

    await narrativeBaselinePrompt(readCtx(), {
      branchId: BRANCH,
      definition: DEFINITION,
      settings: SETTINGS,
    })

    const id = TEMPLATE_IDS.perTurnNarrative
    const entry = [id, [...variableNamesForTemplate(id)].sort()]
    expect(
      vi
        .mocked(renderTemplate)
        .mock.calls.map(([of, context]) => [of, Object.keys(context).sort()]),
    ).toEqual([entry, entry])
  })
})

describe('estimateNarrativeBaseline', () => {
  it('reads no store, so an open story counts as one that is not open', async () => {
    // Four entries in the buffer, where any one of the store's three knobs would give five or three.
    const over = { piggybackMode: 'on', protectedBuffer: 4 } as const
    // These stores disagree with SQLite or the input, so a read of any one of them shows.
    currentStoryStore.set({
      storyId: STORY,
      branchId: BRANCH,
      definition: { ...DEFINITION, setting: '' },
      settings: {
        ...SETTINGS,
        piggybackMode: 'off',
        suggestionsEnabled: false,
        suggestionCategories: [],
        fullChapterInBuffer: true,
        partialChapterBuffer: 5,
        protectedBuffer: 0,
      },
    })
    entitiesStore.hydrate(BRANCH, [])
    loreStore.hydrate(BRANCH, [])
    threadsStore.hydrate(BRANCH, [])
    entriesStore.hydrate(BRANCH, [{ ...ENTRIES[7], metadata: null }])
    const whileOpen = await estimate(over)
    resetAllStores()

    expect(whileOpen.status).toBe('ok')
    expect(await estimate(over)).toEqual(whileOpen)
  })

  it('logs a success at debug with its figure and its time', async () => {
    const debug = vi.spyOn(logger, 'debug')
    const warn = vi.spyOn(logger, 'warn')

    const result = await estimate()

    if (result.status !== 'ok') throw new Error(`expected an estimate, got ${result.detail}`)
    expect(debug).toHaveBeenCalledWith('app.prompt_baseline_estimated', {
      branchId: BRANCH,
      baselineTokens: result.baselineTokens,
      ms: expect.any(Number),
    })
    expect(warn).not.toHaveBeenCalled()
  })

  it.each([
    ['one opening and no world rows', OPENING_ONLY, 23],
    ['no entry at all', NO_ENTRIES, 0],
  ])('estimates a branch with %s', async (_name, branchId, bufferTokens) => {
    const result = await estimate({}, branchId)

    expect(result).toEqual({ status: 'ok', baselineTokens: expect.any(Number), bufferTokens })
    // The instructions and the setup alone cost something.
    if (result.status === 'ok') expect(result.baselineTokens).toBeGreaterThan(bufferTokens)
  })

  it('turns a read that throws into an error with one warning', async () => {
    const warn = vi.spyOn(logger, 'warn')
    const queryAll = async () => {
      throw new Error('disk I/O error')
    }

    const result = await estimateNarrativeBaseline(
      { ...readCtx(), queryAll },
      { branchId: BRANCH, definition: DEFINITION, settings: SETTINGS },
    )

    expect(result).toEqual({ status: 'error', detail: 'disk I/O error' })
    expect(warn.mock.calls).toEqual([
      ['app.prompt_baseline_failed', { branchId: BRANCH, detail: 'disk I/O error' }],
    ])
  })

  it('turns a render that throws into an error with one warning', async () => {
    const warn = vi.spyOn(logger, 'warn')
    vi.mocked(renderTemplate).mockImplementationOnce(() => {
      throw new Error('undefined filter: prose_join')
    })

    expect(await estimate()).toEqual({ status: 'error', detail: 'undefined filter: prose_join' })
    expect(warn.mock.calls).toEqual([
      ['app.prompt_baseline_failed', { branchId: BRANCH, detail: 'undefined filter: prose_join' }],
    ])
  })

  it('turns a count that throws into an error with one warning', async () => {
    const warn = vi.spyOn(logger, 'warn')
    vi.mocked(countTokens).mockImplementationOnce(() => {
      throw new Error('out of memory')
    })

    // Its one entry has a stored count, and no other case has counted this setting.
    const result = await estimateNarrativeBaseline(readCtx(), {
      branchId: OPENING_ONLY,
      definition: { ...DEFINITION, setting: 'A salt town that no map has agreed on twice.' },
      settings: SETTINGS,
    })

    expect(result).toEqual({ status: 'error', detail: 'out of memory' })
    expect(warn.mock.calls).toEqual([
      ['app.prompt_baseline_failed', { branchId: OPENING_ONLY, detail: 'out of memory' }],
    ])
  })
})

/** Each row with its price worked out: `tokens` is a function, which equality can't compare. */
async function pricedRows() {
  const costs = await readBranchRowCosts(readCtx(), { branchId: BRANCH, definition: DEFINITION })
  if (costs === null) throw new Error('expected the rows')
  return Object.fromEntries(
    Object.entries(costs).map(([type, rows]) => [
      type,
      rows.map(({ id, name, tokens }) => ({ id, name, tokens: tokens() })),
    ]),
  )
}

describe('readBranchRowCosts', () => {
  // Ives is no lead: only the branch's own entries put him in the scene, and so in the scope.
  it("prices the branch's rows at its own scene, with no story open", async () => {
    const costs = await readBranchRowCosts(readCtx(), { branchId: BRANCH, definition: DEFINITION })

    expect(costs?.happenings.find((row) => row.id === WATCH.id)?.tokens()).toBe(
      tokenCost(happeningRenderedText(WATCH, 'Known to: Ives (stood the watch)'), 'happenings', {
        params: RANKER_DEFAULTS,
        countTokens,
      }),
    )
    expect(costs?.entities.map((row) => row.name).sort()).toEqual([
      'Brass lantern',
      'Harrow Keep',
      'Ives',
      'Kael',
      'The Ashen Circle',
      'The Drowned Chapel',
      'The Gatehouse',
      'Winch key',
    ])
    // The Location line is the scene's current location.
    expect(costs?.entities.find((row) => row.id === IVES)?.tokens()).toBe(
      tokenCost(
        'Ives (not in the scene): The youngest of the gate wardens, and the only one awake.\nLocation: The Gatehouse',
        'entities',
        { params: RANKER_DEFAULTS, countTokens },
      ),
    )
  })

  it('adds the lead to the knowers as the definition it is given says, not the open one', async () => {
    const thirdPerson: StoryDefinition = { ...DEFINITION, mode: 'creative', narration: 'third' }
    const open = (definition: StoryDefinition) =>
      currentStoryStore.set({ storyId: STORY, branchId: AWAY, definition, settings: SETTINGS })
    const read = async (definition: StoryDefinition) => {
      const costs = await readBranchRowCosts(readCtx(), { branchId: AWAY, definition })
      return costs?.happenings.find((row) => row.id === WRECK.id)?.tokens()
    }
    const priced = (knowers: string | null) =>
      tokenCost(happeningRenderedText(WRECK, knowers), 'happenings', {
        params: RANKER_DEFAULTS,
        countTokens,
      })

    open(thirdPerson)
    expect(await read(DEFINITION)).toBe(priced('Known to: Rook (saw it from the bank)'))
    open(DEFINITION)
    expect(await read(thirdPerson)).toBe(priced(null))
  })

  it('takes its rows and scene from SQLite, whatever the entry and entity stores hold', async () => {
    const rows = await openStory(SETTINGS)
    // Both stores disagree with SQLite, so a read of either one shows.
    entitiesStore.hydrate(
      BRANCH,
      rows.map((row) => ({ ...row, name: `${row.name}, as the store has it` })),
    )
    entriesStore.hydrate(BRANCH, [
      entry(9, 'ai_reply', 'Kael walked back to the keep on his own.', {
        metadata: { sceneEntities: [KAEL], currentLocationId: null, worldTime: 1800 },
      }),
    ])
    const whileOpen = await pricedRows()
    resetAllStores()

    expect(whileOpen.entities).toHaveLength(8)
    expect(await pricedRows()).toEqual(whileOpen)
  })

  it('reads a branch with no entry and no world rows', async () => {
    expect(
      await readBranchRowCosts(readCtx(), { branchId: NO_ENTRIES, definition: DEFINITION }),
    ).toEqual({ entities: [], lore: [], happenings: [], threads: [], chapters: [] })
  })

  it('gives null and one warning when a read throws', async () => {
    const warn = vi.spyOn(logger, 'warn')
    const queryAll = async () => {
      throw new Error('disk I/O error')
    }

    const costs = await readBranchRowCosts(
      { ...readCtx(), queryAll },
      { branchId: BRANCH, definition: DEFINITION },
    )

    expect(costs).toBeNull()
    expect(warn.mock.calls).toEqual([
      ['app.row_costs_read_failed', { branchId: BRANCH, detail: 'disk I/O error' }],
    ])
  })
})
