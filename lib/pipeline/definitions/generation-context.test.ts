import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

import { describeCalendarVocabulary, EARTH_GREGORIAN } from '@/lib/calendar'
import {
  STORY_SETTINGS_DEFAULTS,
  emptyEntityState,
  storyEntries,
  type Entity,
  type EntryMetadata,
  type StoryEntry,
  type StorySettings,
} from '@/lib/db'
import { logger } from '@/lib/diagnostics'
import { IdBiMap } from '@/lib/ids'
import { makeEntity } from '@/lib/list-modules/__tests__/fixtures'
import { renderTemplate, TEMPLATE_IDS, VARIABLES, type TemplateId } from '@/lib/prompts'
import type {
  Candidate,
  CandidateKind,
  EntityRow,
  LoreRow,
  RetrievalSuccess,
  ThreadRow,
} from '@/lib/retrieval'
import { retrievalSuccess } from '@/lib/retrieval/__tests__/outcome'
import { currentStoryStore, entitiesStore, entriesStore } from '@/lib/stores'
import { countTokens } from '@/lib/tokens'
import {
  emptyEntityView,
  resolveLead,
  type CharacterStateView,
  type FactionStateView,
  type ItemStateView,
  type LocationStateView,
} from '@/lib/world'

import { createPhaseDb, resetPhaseDb, type PhaseDb } from './__tests__/phase-db'
import { buildGenerationContext, PROMPT_ENTITY_FIELDS } from './generation-context'
import { RETRIEVAL_INTERMEDIATE_KEY } from './intermediates'

const definition = {
  mode: 'adventure' as const,
  narration: 'first' as const,
  genre: { label: 'Fantasy', promptBody: 'High fantasy realm.' },
  tone: { label: 'Wry', promptBody: '   ' }, // whitespace-only: must NOT leak a Tone header
  setting: 'A keep on a hill.',
  calendarSystemId: 'gregorian',
  worldTimeOrigin: { year: 0 },
}

// promptBufferTake reads three settings, and `as never` on a partial literal
// hides a missing one as `undefined` rather than failing to compile.
function storySettings(overrides: Partial<StorySettings> = {}): StorySettings {
  return { ...STORY_SETTINGS_DEFAULTS, ...overrides }
}

// protectedBuffer 0 makes the shared window exactly partialChapterBuffer; the
// spillover floor has its own cases below.
const settings = storySettings({ partialChapterBuffer: 3, protectedBuffer: 0 })

function entry(id: string, position: number, content: string, kind = 'ai_reply') {
  return {
    id,
    branchId: 'b1',
    position,
    kind,
    content,
    chapterId: null,
    metadata: null,
    createdAt: 0,
  }
}

const LOC_A = 'loc_00000000-0000-4000-8000-0000000000a1'
const LOC_B = 'loc_00000000-0000-4000-8000-0000000000b2'

function sceneMetadata(currentLocationId: string | null, sceneEntities: string[] = []) {
  return { sceneEntities, currentLocationId, worldTime: 0 }
}

function candidate(kind: CandidateKind, id: string, displayName: string): Candidate {
  const base = {
    id,
    displayName,
    renderedText: `${displayName} rendered`,
    sims: [0, 0, 0],
    vector: new Float32Array([1, 0, 0]),
    chaptersOld: 0,
    pinSignal: 0,
    keywordHits: [],
    embeddingStale: false,
  }
  switch (kind) {
    case 'entity':
      return {
        ...base,
        kind,
        entity: {
          kind: 'character',
          name: displayName,
          description: null,
          status: 'active',
          state: emptyEntityView('character'),
        },
      }
    case 'happening':
      return { ...base, kind, commonKnowledge: false, occurredAtEntryId: null, awarenessIds: [] }
    case 'lore':
      return { ...base, kind }
    case 'thread':
      return { ...base, kind, status: 'pending' }
    case 'chapter':
      return { ...base, kind, chapterNumber: 1 }
  }
}

function entityRow(id: string, name: string): EntityRow {
  return { id, kind: 'character', status: 'active', injectionMode: 'auto', name, description: null }
}

function loreRow(id: string, title: string): LoreRow {
  return { id, title, body: null, injectionMode: 'always', priority: 0 }
}

function threadRow(id: string, title: string): ThreadRow {
  return { id, status: 'active', injectionMode: 'auto', title, description: null }
}

// What loadSourceRows hangs off a floor row (lib/retrieval/source-rows.ts); StructuralFloor's
// types omit it, so only a runtime fixture carries it in. Spread onto all four fixtures.
const LOADED_EXTRAS = { embeddingStale: true, keywords: ['ghost'], resolvedAtEntryId: 'entry_1' }

const keysOf = (bucket: unknown) => (bucket as object[]).map((r) => Object.keys(r).sort())

let testDb: PhaseDb

beforeAll(async () => {
  testDb = await createPhaseDb()
})

beforeEach(() => {
  resetPhaseDb(testDb)
  currentStoryStore.__reset()
  entriesStore.__reset()
  entitiesStore.__reset()
})

const phaseCtx = (intermediates: Record<string, unknown> = {}) => ({
  db: testDb.db,
  storyId: 's1',
  branchId: 'b1',
  intermediates,
})

const seedEntries = (rows: StoryEntry[]) =>
  testDb.db.insert(storyEntries).values(rows).onConflictDoNothing()

/**
 * Seeds the sources the builder reads, then calls it: a case states only what it
 * is about, and everything it omits stays at the fixture default.
 * onConflictDoNothing because a case that builds twice seeds the same rows twice.
 */
type BuildArgs = {
  entries?: StoryEntry[]
  entities?: unknown[]
  definition?: unknown
  settings?: StorySettings
  idMap?: IdBiMap
  templateId?: TemplateId
  retrieval?: RetrievalSuccess
  piggybackFires?: boolean
  suggestionsFire?: boolean
  refreshGuidance?: string
  priceHistory?: boolean
}

async function buildLoad(args: BuildArgs) {
  currentStoryStore.set({
    storyId: 's1',
    branchId: 'b1',
    definition: (args.definition ?? definition) as never,
    settings: args.settings ?? settings,
  })
  // A store holds one branch, so every fixture row is b1's.
  entitiesStore.hydrate(
    'b1',
    (args.entities ?? []).map((e) => ({ ...(e as object), branchId: 'b1' })) as never[],
  )
  if (args.entries?.length) await seedEntries(args.entries)

  const intermediates: Record<string, unknown> = {}
  if (args.idMap) intermediates.idMap = args.idMap
  if (args.retrieval) intermediates[RETRIEVAL_INTERMEDIATE_KEY] = { ...args.retrieval, ok: true }

  const load = await buildGenerationContext(phaseCtx(intermediates), {
    phaseName: 'narrative',
    templateId: args.templateId ?? TEMPLATE_IDS.perTurnNarrative,
    piggybackFires: args.piggybackFires,
    suggestionsFire: args.suggestionsFire,
    refreshGuidance: args.refreshGuidance,
    priceHistory: args.priceHistory,
  })
  if (!load.ok) throw new Error(`expected a context, got ${JSON.stringify(load.result)}`)
  return load
}

async function buildContext(args: BuildArgs): Promise<Record<string, unknown>> {
  return (await buildLoad(args)).context
}

describe('buildGenerationContext', () => {
  it('drops system entries outright', async () => {
    const entries = [
      entry('e1', 1, 'one'),
      entry('e2', 2, 'two'),
      entry('e3', 3, 'three'),
      entry('sys', 4, 'ERROR', 'system'),
      entry('e5', 5, 'five'),
    ] as never[]
    const ctx = await buildContext({
      entries,
      // Wide enough that composition windows nothing out, so the assertion
      // isolates the system-kind exclusion.
      settings: storySettings({ partialChapterBuffer: 10, protectedBuffer: 0 }),
    })
    const contents = (ctx.entries as { content: string }[]).map((e) => e.content)
    expect(contents).toEqual(['one', 'two', 'three', 'five'])
    expect(contents).not.toContain('ERROR')
  })

  it('exposes all three buffer knobs through userSettings', async () => {
    const ctx = await buildContext({ settings })
    expect(ctx.userSettings).toEqual({
      fullChapterInBuffer: false,
      partialChapterBuffer: 3,
      protectedBuffer: 0,
    })
  })

  it('emits every variable the generationContext registry pins', async () => {
    const ctx = await buildContext({})
    for (const variable of VARIABLES.generationContext) {
      expect(Object.keys(ctx)).toContain(variable.name)
    }
  })

  it('normalizes whitespace-only definitional fields to empty string', async () => {
    const ctx = await buildContext({})
    expect((ctx.definition as typeof definition).tone.promptBody).toBe('')
    expect((ctx.definition as typeof definition).setting).toBe('A keep on a hill.')
  })

  it('trims the whitespace around definitional prose', async () => {
    const ctx = await buildContext({
      definition: {
        ...definition,
        setting: '\nA keep on a hill.\n',
        genre: { label: 'Fantasy', promptBody: '\n\nHigh fantasy realm.  ' },
        tone: { label: 'Wry', promptBody: '  Dry.\n' },
      },
    })
    const trimmed = ctx.definition as typeof definition
    expect(trimmed.setting).toBe('A keep on a hill.')
    expect(trimmed.genre.promptBody).toBe('High fantasy realm.')
    expect(trimmed.tone.promptBody).toBe('Dry.')
  })

  it('substitutes entity UUIDs to placeholders', async () => {
    const entities = [
      {
        id: 'char_00000000-0000-4000-8000-000000000001',
        kind: 'character',
        name: 'Mara',
        description: 'A knight.',
        status: 'active',
        injectionMode: 'auto',
      },
    ] as never[]
    const ctx = await buildContext({ entities })
    expect((ctx.entities as { id: string }[])[0]!.id).toBe('c1')
  })

  describe('lead', () => {
    const LEAD = 'char_00000000-0000-4000-8000-000000000001'
    const OTHER = 'char_00000000-0000-4000-8000-000000000002'
    const character = (id: string, name: string, over: object = {}) => ({
      id,
      kind: 'character',
      name,
      description: null,
      status: 'active',
      injectionMode: 'auto',
      isLead: 0,
      ...over,
    })

    afterEach(() => {
      vi.restoreAllMocks()
    })

    it('names the flagged lead by its placeholder and its name on one line', async () => {
      const ctx = await buildContext({
        entities: [character(OTHER, 'Jorin'), character(LEAD, 'Mara\nthe Bold', { isLead: 1 })],
      })
      expect(ctx.lead).toEqual({ id: 'c2', name: 'Mara the Bold' })
      expect((ctx.entities as { id: string; name: string }[])[1]).toMatchObject({ id: 'c2' })
    })

    it('is null when no row on the branch carries the flag', async () => {
      const ctx = await buildContext({ entities: [character(LEAD, 'Mara')] })
      expect(ctx.lead).toBeNull()
    })

    it('is null with two flagged rows, and logs the double from its site', async () => {
      const error = vi.spyOn(logger, 'error').mockImplementation(() => {})
      const ctx = await buildContext({
        entities: [
          character(OTHER, 'Jorin', { isLead: 1 }),
          character(LEAD, 'Mara', { isLead: 1 }),
        ],
      })
      expect(ctx.lead).toBeNull()
      expect(error).toHaveBeenCalledWith('pipeline.lead_double', {
        site: 'generation-context',
        branchId: 'b1',
        ids: [OTHER, LEAD],
      })
    })
  })

  describe('currentTime', () => {
    const atTime = (position: number, kind: StoryEntry['kind'], worldTime?: number) =>
      ({
        ...entry(`e${position}`, position, `prose ${position}`, kind),
        metadata:
          worldTime === undefined
            ? null
            : { sceneEntities: [], currentLocationId: null, worldTime },
      }) as never
    const gregorian = {
      ...definition,
      calendarSystemId: 'earth-gregorian',
      worldTimeOrigin: { year: 1200, month: 3, day: 14, hour: 9, minute: 0, second: 0 },
    }

    it("renders the latest entry's world time in the calendar's display format", async () => {
      const ctx = await buildContext({
        definition: gregorian,
        entries: [atTime(1, 'ai_reply', 0), atTime(2, 'user_action', 90061)],
      })
      expect(ctx.currentTime).toBe('March 15, 1200 AD 10:01')
    })

    it('reads past a system entry at the tail', async () => {
      const ctx = await buildContext({
        definition: gregorian,
        entries: [atTime(1, 'ai_reply', 90061), atTime(2, 'system', 0)],
      })
      expect(ctx.currentTime).toBe('March 15, 1200 AD 10:01')
    })

    it('is null when the latest entry has no world time', async () => {
      const ctx = await buildContext({
        definition: gregorian,
        entries: [atTime(1, 'ai_reply', 90061), atTime(2, 'user_action')],
      })
      expect(ctx.currentTime).toBeNull()
    })

    it("is null when the calendar can't render it", async () => {
      const ctx = await buildContext({
        definition: gregorian,
        entries: [atTime(1, 'ai_reply', Number.MAX_SAFE_INTEGER)],
      })
      expect(ctx.currentTime).toBeNull()
    })

    it("is null for a template that doesn't read it, which skips the read", async () => {
      const ctx = await buildContext({
        definition: gregorian,
        entries: [atTime(1, 'ai_reply', 90061)],
        templateId: TEMPLATE_IDS.suggestionRefresh,
      })
      expect(ctx.currentTime).toBeNull()
    })
  })

  it("passes the story's composerWrapPov through", async () => {
    const third = await buildContext({ settings: storySettings({ composerWrapPov: 'third' }) })
    expect(third.composerWrapPov).toBe('third')
    const first = await buildContext({ settings: storySettings({ composerWrapPov: 'first' }) })
    expect(first.composerWrapPov).toBe('first')
  })

  // Packs are user-authored, so whatever reaches the context is template surface
  // whether the bundled template renders it or not. Passing the drizzle row whole
  // would silently enrol every future column and make it undroppable.
  it('projects entities to PROMPT_ENTITY_FIELDS, dropping the rest of the row', async () => {
    const ctx = await buildContext({
      entities: [
        {
          id: 'char_00000000-0000-4000-8000-000000000001',
          kind: 'character',
          name: 'Mara',
          description: 'A knight.',
          status: 'active',
          retiredReason: null,
          injectionMode: 'auto',
          nameCollisionFlag: 0,
          nameCollisionPartnerId: null,
          nameCollisionReason: null,
          state: { traits: ['stoic'] },
          tags: ['secret'],
          embeddingStale: 1,
          createdAt: 1,
          updatedAt: 2,
        } as never,
      ],
    })
    const [entity] = ctx.entities as Record<string, unknown>[]
    expect(Object.keys(entity).sort()).toEqual([...PROMPT_ENTITY_FIELDS].sort())
  })

  it('extracts sceneEntities from the last non-system entry, substituted like the entities', async () => {
    const leadId = 'char_00000000-0000-4000-8000-000000000001'
    const entries = [
      {
        ...entry('e1', 1, 'The gate creaks open.', 'opening'),
        metadata: { sceneEntities: [leadId], currentLocationId: null, worldTime: 0 },
      },
      entry('sys', 2, 'ERROR', 'system'),
    ] as never[]
    const entities = [
      {
        id: leadId,
        kind: 'character',
        name: 'Mara',
        description: 'A knight.',
        status: 'active',
        injectionMode: 'auto',
      },
    ] as never[]
    const ctx = await buildContext({
      entries,
      entities,
    })
    expect(ctx.sceneEntities).toEqual([(ctx.entities as { id: string }[])[0]!.id])

    const prompt = renderTemplate(TEMPLATE_IDS.perTurnNarrative, ctx).user
    expect(prompt).toContain('# In scene')
    expect(prompt).toContain('A knight.')
  })

  it('yields empty sceneEntities when no entry carries scene metadata', async () => {
    const ctx = await buildContext({ entries: [entry('e1', 1, 'one')] as never[] })
    expect(ctx.sceneEntities).toEqual([])
  })

  // End-to-end, not a mechanism check: the builder composes the window and the
  // template renders it whole, so the composed list is asserted on its own
  // before the render assertions ride on top of it.
  it('renders the per-turn template over exactly the composed window', async () => {
    const entries = [
      entry('e1', 1, 'first-line'),
      entry('e2', 2, 'second-line'),
      entry('e3', 3, 'third-line'),
      entry('e4', 4, 'fourth-line'),
      entry('e5', 5, 'The gate creaks open.'),
    ] as never[]
    const ctx = await buildContext({ entries })
    expect((ctx.entries as { content: string }[]).map((e) => e.content)).toEqual([
      'third-line',
      'fourth-line',
      'The gate creaks open.',
    ])

    const { system, user } = renderTemplate(TEMPLATE_IDS.perTurnNarrative, ctx)
    expect(system).toContain('# Setting')
    expect(system).toContain('# Genre')
    expect(system).not.toContain('# Tone') // whitespace-only tone.promptBody guarded out
    expect(user).not.toContain('# Setting')
    expect(user).toContain('The gate creaks open.')
    expect(user).toContain('third-line')
    expect(user).toContain('fourth-line')
    expect(user).not.toContain('first-line') // composed out, three entries back
    expect(user).not.toContain('second-line')
  })

  // story_entries.content persists the reply verbatim; the reader renders
  // stripTrailingBlocks(...).prose. Re-injecting the raw column feeds the model
  // its own markup back as narrative and diverges from what the user sees.
  it("carries the reader's prose, not the persisted trailing blocks", async () => {
    const ctx = await buildContext({
      entries: [
        entry('e1', 1, 'The gate creaks open.\n<state><summary>At the gate</summary></state>'),
        entry('e2', 2, 'I step through.', 'user_action'),
      ] as never[],
    })

    expect((ctx.entries as { content: string }[]).map((e) => e.content)).toEqual([
      'The gate creaks open.',
      'I step through.',
    ])

    const prompt = renderTemplate(TEMPLATE_IDS.perTurnNarrative, ctx).user
    expect(prompt).toContain('The gate creaks open.')
    expect(prompt).not.toContain('<state>')
    expect(prompt).not.toContain('At the gate')
  })

  it('drops entries belonging to another branch', async () => {
    const ctx = await buildContext({
      entries: [entry('e1', 1, 'ours'), { ...entry('e2', 2, 'theirs'), branchId: 'b2' }] as never[],
    })
    expect((ctx.entries as { content: string }[]).map((e) => e.content)).toEqual(['ours'])
  })

  it('always carries suggestionSlots; suggestionsFire gates only the instruction', async () => {
    const paletteSettings = storySettings({
      suggestionCategories: [
        {
          id: 'cat_a',
          label: 'Action',
          promptHint: 'Do something.',
          color: 'red',
          enabled: true,
          order: 0,
        },
      ],
    })
    // The slots are the story's palette, not an instruction to emit — a caller
    // that renders a template reading them (suggestion-refresh) must not have
    // to claim it is "firing" to receive its own subject matter.
    const quiet = await buildContext({ settings: paletteSettings })
    expect(quiet.suggestionSlots).toEqual([
      { ref: 'cat1', label: 'Action', promptHint: 'Do something.' },
    ])
    expect(quiet.suggestionsFire).toBe(false)

    const firing = await buildContext({ settings: paletteSettings, suggestionsFire: true })
    expect(firing.suggestionsFire).toBe(true)
  })

  it('re-gates suggestionsFire to false when the palette has nothing enabled', async () => {
    const ctx = await buildContext({
      settings: storySettings({ suggestionCategories: [] }),
      suggestionsFire: true,
    })
    expect(ctx.suggestionsFire).toBe(false)
  })

  it('emits placeholder-ref slots for the enabled categories, in order, when suggestionsFire is true', async () => {
    const ctx = await buildContext({
      settings: storySettings({
        suggestionCategories: [
          {
            id: 'cat_a',
            label: 'Action',
            promptHint: 'Do something.',
            color: 'red',
            enabled: true,
            order: 0,
          },
          {
            id: 'cat_b',
            label: 'Dialogue',
            promptHint: 'Say something.',
            color: 'blue',
            enabled: false,
            order: 1,
          },
        ],
      }),
      suggestionsFire: true,
    })
    expect(ctx.suggestionSlots).toEqual([
      { ref: 'cat1', label: 'Action', promptHint: 'Do something.' },
    ])
  })

  it('forces suggestionsFire back to false when the caller says true but every category is disabled', async () => {
    const ctx = await buildContext({
      settings: storySettings({
        suggestionCategories: [
          {
            id: 'cat_a',
            label: 'Action',
            promptHint: 'Do something.',
            color: 'red',
            enabled: false,
            order: 0,
          },
        ],
      }),
      suggestionsFire: true,
    })
    expect(ctx.suggestionsFire).toBe(false)
    expect(ctx.suggestionSlots).toEqual([])
  })

  it('passes suggestionCount through from settings regardless of whether suggestions fire', async () => {
    const ctx = await buildContext({ settings: storySettings({ suggestionCount: 5 }) })
    expect(ctx.suggestionCount).toBe(5)
  })

  it('defaults refreshGuidance to empty and normalizes a whitespace-only steer', async () => {
    const empty = await buildContext({})
    expect(empty.refreshGuidance).toBe('')

    const blank = await buildContext({ refreshGuidance: '   ' })
    expect(blank.refreshGuidance).toBe('')

    const steered = await buildContext({ refreshGuidance: 'I sneak around the back' })
    expect(steered.refreshGuidance).toBe('I sneak around the back')
  })

  it('resolves calendarVocabulary for a known id, and falls back to earth-gregorian for an unknown one', async () => {
    const knownCtx = await buildContext({
      definition: { ...definition, calendarSystemId: 'earth-gregorian' },
    })
    expect(knownCtx.calendarVocabulary).not.toBeNull()
    expect((knownCtx.calendarVocabulary as { baseUnitName: string }).baseUnitName).toBe('second')

    const unknownCtx = await buildContext({
      definition: { ...definition, calendarSystemId: 'nonexistent-calendar' },
    })
    // Same fallback the reader's world-time footer uses (resolveCalendar) —
    // prompt and footer must describe the same calendar.
    expect(unknownCtx.calendarVocabulary).toEqual(describeCalendarVocabulary(EARTH_GREGORIAN))
  })

  it('emits no runtime key the generationContext registry does not define', async () => {
    const ctx = await buildContext({})
    const defined = VARIABLES.generationContext.map((v) => v.name)
    expect(Object.keys(ctx).filter((key) => !defined.includes(key))).toEqual([])
  })
})

// `total` entries, the last `openTail` of them in the open region (chapterId
// null); everything before that closed under one chapter.
function branchEntries(total: number, openTail: number) {
  return Array.from({ length: total }, (_, i) => ({
    ...entry(`e${i + 1}`, i + 1, `line-${i + 1}`),
    chapterId: i < total - openTail ? 'chap_x' : null,
  })) as never[]
}

const contentsOf = (ctx: Record<string, unknown>) =>
  (ctx.entries as { content: string }[]).map((e) => e.content)

describe('buildGenerationContext — composed prompt buffer', () => {
  it('windows partial mode to partialChapterBuffer, tail-first', async () => {
    const ctx = await buildContext({
      entries: branchEntries(40, 15),
      settings: storySettings({
        fullChapterInBuffer: false,
        partialChapterBuffer: 4,
        protectedBuffer: 0,
      }),
    })
    expect(contentsOf(ctx)).toEqual(['line-37', 'line-38', 'line-39', 'line-40'])
  })

  // Distinguishes the two modes on the same fixture: partial gives 4, full 15.
  // Reachable only from chapterId, so it also pins that composition runs before
  // the entry -> { content } map strips it.
  it('takes the whole open region in full mode', async () => {
    const ctx = await buildContext({
      entries: branchEntries(40, 15),
      settings: storySettings({
        fullChapterInBuffer: true,
        partialChapterBuffer: 4,
        protectedBuffer: 0,
      }),
    })
    expect(contentsOf(ctx)).toHaveLength(15)
    expect(contentsOf(ctx)[0]).toBe('line-26')
    expect(contentsOf(ctx).at(-1)).toBe('line-40')
  })

  // cadence.md -> Composition rule: a short open region is filled from the
  // previous chapter up to protectedBuffer, so the window crosses the boundary.
  it('widens past the open region to satisfy the protectedBuffer floor', async () => {
    const ctx = await buildContext({
      entries: branchEntries(40, 3),
      settings: storySettings({
        fullChapterInBuffer: false,
        partialChapterBuffer: 4,
        protectedBuffer: 22,
      }),
    })
    expect(contentsOf(ctx)).toHaveLength(22)
    expect(contentsOf(ctx)[0]).toBe('line-19')
  })

  // Contract pin for the piggyback fallback classifier, which passes exactly
  // the tail pair it wants extracted rather than a branch: under the shipped
  // defaults the composition must not truncate a caller window that short.
  it('leaves a two-entry caller window intact under the default knobs', async () => {
    const ctx = await buildContext({
      entries: branchEntries(2, 2),
      settings: storySettings(),
    })
    expect(contentsOf(ctx)).toEqual(['line-1', 'line-2'])
  })

  // The boundary the pin above sits on, and the cost of crossing it. take is
  // max(protectedBuffer, min(openCount, wanted)), so a protectedBuffer of 0 over
  // a region with no open entries composes to nothing at all and the classifier
  // gets its extraction instruction with no prose beneath it. Reachable once a
  // close stamps chapterId on recent entries.
  it('composes that same pair away at protectedBuffer 0 once both entries are chaptered', async () => {
    const ctx = await buildContext({
      entries: branchEntries(2, 0),
      settings: storySettings({ protectedBuffer: 0 }),
    })
    expect(contentsOf(ctx)).toEqual([])
  })
})

// architecture.md → The pre-send check: Story so far is priced from the buffer's stored counts, so the
// narrative call alone asks for their sums.
describe('buildGenerationContext — history prose', () => {
  const STATE = '\n<state>\n<scene_entities>c1</scene_entities>\n</state>'
  const rows = () =>
    [
      { ...entry('e1', 1, 'The tide is out.', 'opening'), contentTokens: 5 },
      { ...entry('e2', 2, 'I go down to the water.', 'user_action'), contentTokens: null },
      { ...entry('e3', 3, `The water is cold.${STATE}`, 'ai_reply'), contentTokens: 40 },
    ] as never[]

  it("sums the buffer's prose and stored counts, a null count taken from its prose", async () => {
    const load = await buildLoad({
      entries: rows(),
      settings: storySettings({ partialChapterBuffer: 10, protectedBuffer: 0 }),
      priceHistory: true,
    })

    expect(load.historyProse).toEqual({
      chars: 'The tide is out.I go down to the water.The water is cold.'.length,
      tokens: 5 + countTokens('I go down to the water.') + 40,
    })
    expect(load.context).not.toHaveProperty('historyProse')
  })

  it('sums nothing for a phase that prices no history', async () => {
    const load = await buildLoad({ entries: rows(), settings: storySettings() })

    expect(load).not.toHaveProperty('historyProse')
  })
})

// The composed window IS the prompt window (cadence.md → Composition rule): a
// template that re-trimmed `entries` by partialChapterBuffer would send the
// narrative and the chips two different stories. Full mode opens the widest gap
// between the composed window and that knob.
describe('buildGenerationContext — composed window reaches the bundled templates whole', () => {
  const settings = storySettings({
    fullChapterInBuffer: true,
    partialChapterBuffer: 3,
    protectedBuffer: 0,
  })
  const context = () => buildContext({ entries: branchEntries(40, 12), settings })

  it('composes wider than partialChapterBuffer, so a re-trim would be visible', async () => {
    expect(contentsOf(await context())).toHaveLength(12)
    expect(contentsOf(await context()).length).toBeGreaterThan(settings.partialChapterBuffer)
  })

  it.each([TEMPLATE_IDS.perTurnNarrative, TEMPLATE_IDS.suggestionRefresh])(
    'renders every composed entry in %s',
    async (templateId) => {
      const ctx = await context()
      const prompt = renderTemplate(templateId, ctx).user
      const composed = contentsOf(ctx)
      expect(composed).toHaveLength(12)
      for (const content of composed) expect(prompt).toContain(content)
    },
  )
})

const CHAR_ID = 'char_00000000-0000-4000-8000-0000000000c1'
const CHAR_ID_2 = 'char_00000000-0000-4000-8000-0000000000c2'
const LORE_ID = 'lore_00000000-0000-4000-8000-0000000000d1'
const HAP_ID = 'hap_00000000-0000-4000-8000-0000000000e1'
const THR_ID = 'thr_00000000-0000-4000-8000-0000000000f1'
const THR_ID_2 = 'thr_00000000-0000-4000-8000-0000000000f2'
const CHAP_ID = 'chap_00000000-0000-4000-8000-00000000a001'

const RETRIEVED_KEYS = [
  'retrievedEntities',
  'retrievedLore',
  'retrievedHappenings',
  'retrievedThreads',
  'retrievedChapters',
] as const

const namesOf = (bucket: unknown) => (bucket as { displayName: string }[]).map((r) => r.displayName)

// Pre-seeded so a placeholder assertion pins the id it came from rather than
// the order substituteIds happens to walk the context keys in.
function seededIdMap(...ids: string[]): IdBiMap {
  const idMap = new IdBiMap()
  for (const id of ids) idMap.allocate(id)
  return idMap
}

describe('buildGenerationContext — retrieval bundles', () => {
  const base = () => ({ idMap: seededIdMap(CHAR_ID) })

  const populated = () =>
    retrievalSuccess({
      selected: {
        entities: [candidate('entity', CHAR_ID, 'Mara')],
        lore: [candidate('lore', LORE_ID, 'The Compact')],
        happenings: [candidate('happening', HAP_ID, 'The siege')],
        threads: [candidate('thread', THR_ID, 'Find the heir')],
        chapters: [candidate('chapter', CHAP_ID, 'Chapter One')],
      },
    })

  it('emits an empty array for every retrieved bucket when no retrieval ran', async () => {
    const ctx = await buildContext({ ...base(), retrieval: undefined })
    for (const key of RETRIEVED_KEYS) expect(ctx[key]).toEqual([])
  })

  // Positive control for the emptiness assertion above: the same five keys
  // carry their own bundle and only their own.
  it('routes each bundle to its own bucket', async () => {
    const ctx = await buildContext({ ...base(), retrieval: populated() })
    expect(namesOf(ctx.retrievedEntities)).toEqual(['Mara'])
    expect(namesOf(ctx.retrievedLore)).toEqual(['The Compact'])
    expect(namesOf(ctx.retrievedHappenings)).toEqual(['The siege'])
    expect(namesOf(ctx.retrievedThreads)).toEqual(['Find the heir'])
    expect(namesOf(ctx.retrievedChapters)).toEqual(['Chapter One'])
  })

  // Why those three and nothing else: see promptRows in generation-context.ts.
  it('projects a candidate to id / displayName / renderedText only', async () => {
    const ctx = await buildContext({ ...base(), retrieval: populated() })
    const row = (ctx.retrievedLore as Record<string, unknown>[])[0]!
    expect(Object.keys(row).sort()).toEqual(['displayName', 'id', 'renderedText'])
    expect(row.renderedText).toBe('The Compact rendered')
  })

  it('substitutes retrieved row ids to placeholders, like the entities list', async () => {
    const ctx = await buildContext({ ...base(), retrieval: populated() })
    expect((ctx.retrievedEntities as { id: string }[])[0]!.id).toBe('c1')
  })
})

describe('buildGenerationContext — structural floor', () => {
  const base = () => ({ idMap: seededIdMap(LOC_A) })

  const populated = () =>
    retrievalSuccess({
      floor: {
        sceneEntities: [entityRow(CHAR_ID, 'Mara')],
        currentLocation: entityRow(LOC_A, 'The keep'),
        activeThreads: [threadRow(THR_ID, 'Find the heir')],
        alwaysEntities: [entityRow(CHAR_ID_2, 'Corvin')],
        alwaysLore: [loreRow(LORE_ID, 'The Compact')],
        alwaysThreads: [threadRow(THR_ID_2, 'The debt')],
      },
    })

  it('emits empty lists and a null location when no retrieval ran', async () => {
    const ctx = await buildContext({ ...base(), retrieval: undefined })
    expect(ctx.structuralActiveThreads).toEqual([])
    expect(ctx.structuralPinnedEntities).toEqual([])
    expect(ctx.structuralPinnedLore).toEqual([])
    expect(ctx.structuralPinnedThreads).toEqual([])
    expect(ctx.structuralLocation).toBeNull()
  })

  it('carries every floor field to its own bucket', async () => {
    const ctx = await buildContext({ ...base(), retrieval: populated() })
    expect((ctx.structuralLocation as { name: string }).name).toBe('The keep')
    expect((ctx.structuralActiveThreads as { title: string }[]).map((t) => t.title)).toEqual([
      'Find the heir',
    ])
  })

  // Why they are not one concatenated list: see the structuralPinned* keys in
  // generation-context.ts.
  it('keeps the pinned rows in per-type buckets a template can tell apart', async () => {
    const ctx = await buildContext({ ...base(), retrieval: populated() })
    expect((ctx.structuralPinnedEntities as { name: string }[]).map((e) => e.name)).toEqual([
      'Corvin',
    ])
    expect((ctx.structuralPinnedLore as { title: string }[]).map((l) => l.title)).toEqual([
      'The Compact',
    ])
    expect((ctx.structuralPinnedThreads as { title: string }[]).map((t) => t.title)).toEqual([
      'The debt',
    ])
  })

  it('substitutes floor row ids to placeholders', async () => {
    const ctx = await buildContext({ ...base(), retrieval: populated() })
    expect((ctx.structuralLocation as { id: string }).id).toBe('l1')
  })

  // Floor rows carry LOADED_EXTRAS at runtime but StructuralFloor's types hide it from the
  // compiler, hence the runtime pin.
  it('projects floor rows to render fields only, dropping retrieval bookkeeping', async () => {
    const ctx = await buildContext({
      ...base(),
      retrieval: retrievalSuccess({
        floor: {
          sceneEntities: [{ ...entityRow(CHAR_ID, 'Mara'), ...LOADED_EXTRAS } as EntityRow],
          currentLocation: { ...entityRow(LOC_A, 'The keep'), ...LOADED_EXTRAS } as EntityRow,
          activeThreads: [{ ...threadRow(THR_ID, 'Find the heir'), ...LOADED_EXTRAS } as ThreadRow],
          alwaysLore: [{ ...loreRow(LORE_ID, 'The Compact'), ...LOADED_EXTRAS } as LoreRow],
        },
      }),
    })
    expect(Object.keys(ctx.structuralLocation as object).sort()).toEqual([
      'description',
      'id',
      'kind',
      'name',
      'state',
      'status',
    ])
    expect(keysOf(ctx.structuralActiveThreads)).toEqual([['description', 'id', 'status', 'title']])
    expect(keysOf(ctx.structuralPinnedLore)).toEqual([['body', 'id', 'title']])
  })

  // Positive control for the projection assertions: the same leaked fields are
  // present on the rows going in, so those key lists are a filter's output and
  // not just the fixture's own shape.
  it('receives floor rows that do carry the bookkeeping it drops', async () => {
    const leaked = { ...entityRow(CHAR_ID, 'Mara'), ...LOADED_EXTRAS }
    expect(Object.keys(leaked)).toContain('embeddingStale')
    expect(Object.keys(leaked)).toContain('keywords')
    expect(Object.keys(leaked)).toContain('resolvedAtEntryId')
  })
})

describe('buildGenerationContext — locationIds', () => {
  const LOC_C = 'loc_00000000-0000-4000-8000-0000000000c3'
  const LOC_D = 'loc_00000000-0000-4000-8000-0000000000d4'

  const place = (id: string, name: string): EntityRow => ({
    ...entityRow(id, name),
    kind: 'location',
  })

  const base = () => ({ idMap: seededIdMap(LOC_A, LOC_B, LOC_C, LOC_D, CHAR_ID, CHAR_ID_2) })

  it('is empty when no retrieval ran', async () => {
    expect((await buildContext({ ...base(), retrieval: undefined })).locationIds).toEqual([])
  })

  it('collects every place the prompt renders an ID for, in reading order', async () => {
    const ctx = await buildContext({
      ...base(),
      retrieval: {
        ...retrievalSuccess({
          floor: {
            sceneEntities: [place(LOC_B, 'The yard')],
            currentLocation: place(LOC_A, 'The keep'),
            alwaysEntities: [place(LOC_C, 'The shrine')],
          },
          selected: { entities: [candidate('entity', LOC_D, 'The market')] },
        }),
        selectedLocationIds: [LOC_D],
      },
    })
    expect(ctx.locationIds).toEqual(['l2', 'l1', 'l3', 'l4'])
  })

  it('leaves out entities that are not places, from either the floor or the ranker', async () => {
    const ctx = await buildContext({
      ...base(),
      retrieval: {
        ...retrievalSuccess({
          floor: {
            sceneEntities: [entityRow(CHAR_ID, 'Mara')],
            currentLocation: place(LOC_A, 'The keep'),
            alwaysEntities: [entityRow(CHAR_ID_2, 'Corvin')],
          },
          selected: { entities: [candidate('entity', CHAR_ID_2, 'Corvin')] },
        }),
        // The pass reports no ranked place, so the ranked character below must
        // not reach the list even though it renders with a bracketed ID.
        selectedLocationIds: [],
      },
    })
    expect(ctx.locationIds).toEqual(['l1'])
    // Positive control: the ranked character does reach the template with an ID
    // of its own, so exclusion here is about kind rather than about absence.
    expect((ctx.retrievedEntities as { id: string }[]).map((e) => e.id)).toEqual(['c2'])
  })

  it('de-duplicates a place the floor and the ranker both name', async () => {
    const ctx = await buildContext({
      ...base(),
      retrieval: {
        ...retrievalSuccess({
          floor: { currentLocation: place(LOC_A, 'The keep') },
          selected: { entities: [candidate('entity', LOC_A, 'The keep')] },
        }),
        selectedLocationIds: [LOC_A],
      },
    })
    expect(ctx.locationIds).toEqual(['l1'])
  })
})

describe('buildGenerationContext — currentLocationId', () => {
  // LOC_A is l1 and LOC_B is l2, so the two entries below are distinguishable.
  const base = () => ({ idMap: seededIdMap(LOC_A, LOC_B) })

  it('reads the narrative tail, not an earlier entry, and substitutes the id', async () => {
    const ctx = await buildContext({
      ...base(),
      entries: [
        { ...entry('e1', 1, 'one'), metadata: sceneMetadata(LOC_A) },
        { ...entry('e2', 2, 'two'), metadata: sceneMetadata(LOC_B) },
      ] as never[],
    })
    expect(ctx.currentLocationId).toBe('l2')
  })

  it('falls back to null when the tail carries no location', async () => {
    const ctx = await buildContext({ ...base(), entries: [entry('e1', 1, 'one')] as never[] })
    expect(ctx.currentLocationId).toBeNull()
  })

  it('ignores a system row at the tail', async () => {
    const ctx = await buildContext({
      ...base(),
      entries: [
        { ...entry('e1', 1, 'one'), metadata: sceneMetadata(LOC_A) },
        { ...entry('sys', 2, 'ERROR', 'system'), metadata: sceneMetadata(LOC_B) },
      ] as never[],
    })
    expect(ctx.currentLocationId).toBe('l1')
  })
})

describe('buildGenerationContext — data source', () => {
  // No global restoreMocks: a throw in the spy case below would leak the spy into later tests.
  afterEach(() => {
    vi.restoreAllMocks()
  })

  const dbEntry = (
    position: number,
    content: string,
    kind: StoryEntry['kind'] = 'ai_reply',
    metadata: EntryMetadata | null = null,
  ): StoryEntry => ({
    id: `entry_${position}`,
    branchId: 'b1',
    position,
    kind,
    content,
    contentTokens: null,
    chapterId: null,
    metadata,
    createdAt: position,
  })

  function openStory(overrides: Partial<StorySettings> = {}, branchId = 'b1') {
    currentStoryStore.set({
      storyId: 's1',
      branchId,
      definition: definition as never,
      settings: storySettings({ fullChapterInBuffer: true, protectedBuffer: 0, ...overrides }),
    })
    entitiesStore.hydrate(branchId, [])
  }

  async function build(
    intermediates: Record<string, unknown> = {},
    templateId: TemplateId = TEMPLATE_IDS.perTurnNarrative,
  ) {
    const load = await buildGenerationContext(phaseCtx(intermediates), {
      phaseName: 'narrative',
      templateId,
    })
    if (!load.ok) throw new Error(`expected a context, got ${JSON.stringify(load.result)}`)
    return load.context
  }

  it('composes entries from the database rather than a caller-supplied array', async () => {
    openStory()
    await seedEntries([dbEntry(1, 'first'), dbEntry(2, 'second')])

    const context = await build()

    expect((context.entries as { content: string }[]).map((e) => e.content)).toEqual([
      'first',
      'second',
    ])
  })

  it('excludes system rows from lastTurns at both the tail and mid-stack', async () => {
    // A system row can sit mid-stack (defensive) or at the tail (a failed turn's
    // error banner, per classifier-facts.ts) — neither may consume a slot.
    openStory({ classifierContextEntries: 4 })
    await seedEntries([
      dbEntry(1, 'oldest'),
      dbEntry(2, 'second'),
      dbEntry(3, 'ERROR mid-stack', 'system'),
      dbEntry(4, 'third'),
      dbEntry(5, 'fourth'),
      dbEntry(6, 'fifth'),
      dbEntry(7, 'ERROR tail', 'system'),
    ])

    const context = await build({}, TEMPLATE_IDS.piggybackFallbackClassifier)

    expect((context.lastTurns as { content: string }[]).map((e) => e.content)).toEqual([
      'second',
      'third',
      'fourth',
      'fifth',
    ])
  })

  it('scopes lastTurns to the branch', async () => {
    openStory()
    await seedEntries([
      dbEntry(1, 'ours'),
      { ...dbEntry(2, 'theirs'), id: 'entry_other', branchId: 'b2' },
    ])

    const context = await build({}, TEMPLATE_IDS.piggybackFallbackClassifier)

    expect((context.lastTurns as { content: string }[]).map((e) => e.content)).toEqual(['ours'])
  })

  // The entities guard runs before the buffer reads await, so a story opening that publishes
  // another branch's roster during them is only kept out by the entities read itself.
  it('reads no entities from a roster another branch publishes during the buffer reads', async () => {
    openStory()
    const entryReads = await import('./entry-reads')
    const readSceneSource = entryReads.readSceneSource
    vi.spyOn(entryReads, 'readSceneSource').mockImplementation(async (...args) => {
      entitiesStore.hydrate('b2', [
        { id: 'char_00000000-0000-4000-8000-00000000000b', name: 'Theirs', branchId: 'b2' },
      ] as never[])
      return readSceneSource(...args)
    })

    const context = await build()

    expect(context.entities).toEqual([])
  })

  it('projects entries to position, kind and content, carrying no metadata', async () => {
    openStory()
    await seedEntries([
      dbEntry(1, 'prose', 'ai_reply', {
        sceneEntities: [],
        currentLocationId: null,
        worldTime: 42,
        summary: 'a summary',
        reasoning: 'model chain of thought',
      }),
    ])

    const narrative = await build()
    const classifier = await build({}, TEMPLATE_IDS.piggybackFallbackClassifier)

    const rows = [...narrative.entries, ...classifier.lastTurns] as Record<string, unknown>[]
    expect(rows).toHaveLength(2)
    for (const row of rows) expect(row).toEqual({ position: 1, kind: 'ai_reply', content: 'prose' })
  })

  it("carries each entry's kind, so a template can mark the user's turns", async () => {
    openStory()
    await seedEntries([
      dbEntry(1, 'The door is locked.', 'ai_reply'),
      dbEntry(2, 'I pick the lock.', 'user_action'),
    ])

    const narrative = await build()

    expect(narrative.entries.map((e) => e.kind)).toEqual(['ai_reply', 'user_action'])
  })

  // The group's variable set does not shrink; the query behind an unread one does.
  it('skips the reads a template never mentions, leaving the variables empty', async () => {
    openStory()
    // Real scene state, so a read that fired is distinguishable from one that was skipped.
    await seedEntries([
      dbEntry(1, 'prose', 'ai_reply', {
        sceneEntities: [CHAR_ID],
        currentLocationId: LOC_A,
        worldTime: 7,
        summary: 'a summary',
      }),
      dbEntry(2, 'more prose', 'user_action', null),
    ])

    const narrative = await build()
    // Seeded so the scene ids below are pinned placeholders rather than whichever
    // order substituteIds happened to walk the context keys in.
    const classifier = await build(
      { idMap: seededIdMap(CHAR_ID, LOC_A) },
      TEMPLATE_IDS.piggybackFallbackClassifier,
    )

    expect(narrative.entries).toHaveLength(2)
    expect(narrative.lastTurns).toEqual([])
    expect(narrative.sceneMetadata).toMatchObject({ worldTime: 7, summary: 'a summary' })
    expect(classifier.lastTurns).toHaveLength(2)
    expect(classifier.entries).toEqual([])
    // Its in-scene/current-location sections name sceneEntities (piggyback.md → Fallback
    // classifier context), so that read fires too — the skipped pair is what this case turns on.
    expect(classifier.sceneMetadata).toEqual({
      sceneEntities: ['c1'],
      currentLocationId: 'l1',
      worldTime: 7,
      summary: 'a summary',
    })
    for (const key of Object.keys(narrative)) expect(classifier).toHaveProperty(key)
  })

  // No bundled template omits sceneEntities, so the gate's false branch is pack-template-only.
  // Stubbed at templateReads (the gate's input) — a test-only registry template would need
  // excusing from the parity checks and every surface enumerating what a story can run.
  it('skips the scene read for a template naming no scene variable', async () => {
    openStory()
    await seedEntries([
      dbEntry(1, 'prose', 'ai_reply', {
        sceneEntities: [CHAR_ID],
        currentLocationId: LOC_A,
        worldTime: 7,
        summary: 'a summary',
      }),
    ])

    const entryReads = await import('./entry-reads')
    const readSceneSourceSpy = vi.spyOn(entryReads, 'readSceneSource')
    const prompts = await import('@/lib/prompts')
    vi.spyOn(prompts, 'templateReads').mockReturnValue(new Set(['entries']))

    const context = await build()

    expect(readSceneSourceSpy).not.toHaveBeenCalled()
    expect(context.sceneEntities).toEqual([])
    expect(context.currentLocationId).toBeNull()
  })

  it('takes sceneMetadata from the most recent AI entry, not the tail', async () => {
    openStory()
    await seedEntries([
      dbEntry(1, 'ai prose', 'ai_reply', {
        sceneEntities: [CHAR_ID],
        currentLocationId: LOC_A,
        worldTime: 42,
        summary: 'a summary',
        reasoning: 'model chain of thought',
      }),
      dbEntry(2, 'user prose', 'user_action', {
        sceneEntities: [],
        currentLocationId: null,
        worldTime: 0,
      }),
    ])

    const context = await build()

    expect(context.sceneMetadata).toEqual({
      sceneEntities: ['c1'],
      currentLocationId: 'l1',
      worldTime: 42,
      summary: 'a summary',
    })
    expect(context.sceneEntities).toEqual(['c1'])
    expect(context.currentLocationId).toBe('l1')
  })

  // resolveRef reads "in the id map" as "the model was shown this", so an id
  // that only ever appeared in an old entry's roster must not be resolvable.
  it('keeps a departed entity out of the id map when only history names it', async () => {
    openStory()
    await seedEntries([
      dbEntry(1, 'long ago', 'ai_reply', {
        sceneEntities: [CHAR_ID],
        currentLocationId: LOC_B,
        worldTime: 1,
      }),
      dbEntry(2, 'now', 'ai_reply', {
        sceneEntities: [],
        currentLocationId: LOC_A,
        worldTime: 2,
      }),
    ])

    const load = await buildGenerationContext(phaseCtx(), {
      phaseName: 'narrative',
      templateId: TEMPLATE_IDS.perTurnNarrative,
    })

    if (!load.ok) throw new Error('expected a context')
    expect(load.idMap.getPlaceholderFor(CHAR_ID)).toBeUndefined()
    expect(load.idMap.getPlaceholderFor(LOC_B)).toBeUndefined()
    expect(load.idMap.getPlaceholderFor(LOC_A)).toBeDefined()
  })

  it('leaves sceneMetadata empty on a branch with no AI entry yet', async () => {
    openStory()
    await seedEntries([dbEntry(1, 'user prose', 'user_action', null)])

    const context = await build()

    expect(context.sceneMetadata).toEqual({
      sceneEntities: [],
      currentLocationId: null,
      worldTime: 0,
      summary: '',
    })
  })

  // Scene state is what the story is currently in, so it comes off the branch's
  // own tail rather than the window's: a chapter-assigned branch with no
  // protected floor composes an empty buffer, and the scene must survive that.
  it('takes scene state from the branch tail even when the buffer window is empty', async () => {
    openStory({ fullChapterInBuffer: false, partialChapterBuffer: 10, protectedBuffer: 0 })
    await seedEntries([
      {
        ...dbEntry(1, 'closed prose', 'ai_reply', {
          sceneEntities: [],
          currentLocationId: LOC_A,
          worldTime: 0,
        }),
        chapterId: 'chap_00000000-0000-4000-8000-00000000a001',
      },
    ])

    const context = await build()

    expect(context.entries).toEqual([])
    expect(context.currentLocationId).toBe('l1')
  })

  it('refuses the run when the open story is another branch', async () => {
    openStory({}, 'b2')

    const load = await buildGenerationContext(phaseCtx(), {
      phaseName: 'narrative',
      templateId: TEMPLATE_IDS.perTurnNarrative,
    })

    expect(load).toEqual({
      ok: false,
      result: {
        status: 'failed',
        error: {
          kind: 'orchestrator',
          detail: 'narrative: no open story for branch (story s1, branch b1)',
        },
      },
    })
  })

  it('refuses the run when the open story is another story on the same branch', async () => {
    currentStoryStore.set({
      storyId: 's2',
      branchId: 'b1',
      definition: definition as never,
      settings: storySettings(),
    })
    entitiesStore.hydrate('b1', [])

    const load = await buildGenerationContext(phaseCtx(), {
      phaseName: 'suggestion-emission',
      templateId: TEMPLATE_IDS.perTurnNarrative,
    })

    expect(load).toEqual({
      ok: false,
      result: {
        status: 'failed',
        error: {
          kind: 'orchestrator',
          detail: 'suggestion-emission: no open story for branch (story s1, branch b1)',
        },
      },
    })
  })

  it('refuses the run when the entities store is loaded for another branch', async () => {
    currentStoryStore.set({
      storyId: 's1',
      branchId: 'b1',
      definition: definition as never,
      settings: storySettings(),
    })
    entitiesStore.hydrate('b2', [])

    const load = await buildGenerationContext(phaseCtx(), {
      phaseName: 'piggyback-fallback-classifier',
      templateId: TEMPLATE_IDS.piggybackFallbackClassifier,
    })

    expect(load).toEqual({
      ok: false,
      result: {
        status: 'failed',
        error: {
          kind: 'orchestrator',
          detail:
            'piggyback-fallback-classifier: entities store loaded for another branch (story s1, branch b1)',
        },
      },
    })
  })

  it('reuses the run-scoped idMap so placeholders stay stable across phases', async () => {
    openStory()
    const idMap = new IdBiMap()
    const intermediates: Record<string, unknown> = { idMap }

    await build(intermediates)

    expect(intermediates.idMap).toBe(idMap)
  })

  it('installs an idMap on a run that has none, and hands it back', async () => {
    openStory()
    const intermediates: Record<string, unknown> = {}

    const load = await buildGenerationContext(phaseCtx(intermediates), {
      phaseName: 'narrative',
      templateId: TEMPLATE_IDS.perTurnNarrative,
    })

    if (!load.ok) throw new Error('expected a context')
    expect(load.idMap).toBeInstanceOf(IdBiMap)
    expect(intermediates.idMap).toBe(load.idMap)
  })
})

describe('buildGenerationContext — classifierContextEntries', () => {
  const sixEntries = [
    entry('e1', 1, 'e1 oldest'),
    entry('e2', 2, 'e2'),
    entry('e3', 3, 'e3'),
    entry('e4', 4, 'e4'),
    entry('e5', 5, 'e5 the action', 'user_action'),
    entry('e6', 6, 'e6 the reply'),
  ] as never[]

  const contentsOf = (ctx: Record<string, unknown>): string[] =>
    (ctx.lastTurns as { content: string }[]).map((e) => e.content)

  // No global restoreMocks: without this, a thrown assertion in the spy case
  // below leaks the spy into the describe after it.
  afterEach(() => {
    vi.restoreAllMocks()
  })

  // cadence.md → User-tunable knobs: the knob widens the background, and the
  // fixed action-plus-reply pair is a floor it can never cut.
  it('reads the knob many trailing entries for the fallback classifier', async () => {
    const ctx = await buildContext({
      entries: sixEntries,
      settings: storySettings({ classifierContextEntries: 4 }),
      templateId: TEMPLATE_IDS.piggybackFallbackClassifier,
    })

    expect(contentsOf(ctx)).toEqual(['e3', 'e4', 'e5 the action', 'e6 the reply'])
  })

  it.each([0, 1, 2])('never narrows below the fixed pair at %i', async (knob) => {
    const ctx = await buildContext({
      entries: sixEntries,
      settings: storySettings({ classifierContextEntries: knob }),
      templateId: TEMPLATE_IDS.piggybackFallbackClassifier,
    })

    expect(contentsOf(ctx)).toEqual(['e5 the action', 'e6 the reply'])
  })

  // z.number() admits a fractional knob from a hand-edited settings blob;
  // schema-level .int() would refuse to open the story instead of degrading.
  it('truncates a fractional knob down', async () => {
    const ctx = await buildContext({
      entries: sixEntries,
      settings: storySettings({ classifierContextEntries: 3.5 }),
      templateId: TEMPLATE_IDS.piggybackFallbackClassifier,
    })

    expect(contentsOf(ctx)).toEqual(['e4', 'e5 the action', 'e6 the reply'])
  })

  // Defense in depth: z.number() already rejects NaN/Infinity, so this guards a value that
  // reached the read site outside storySettingsSchema — not one a user can produce via the app.
  it('degrades to the pair on a NaN knob', async () => {
    const ctx = await buildContext({
      entries: sixEntries,
      settings: storySettings({ classifierContextEntries: Number.NaN }),
      templateId: TEMPLATE_IDS.piggybackFallbackClassifier,
    })

    expect(contentsOf(ctx)).toEqual(['e5 the action', 'e6 the reply'])
  })

  // cadence.md scopes the knob to the fallback classifier; perTurnNarrative reads
  // worldTimeDeltaBasis off the same query but never lastTurns, so it stays pinned at the pair.
  it('does not widen the narrative path, which reads the basis but not the turns', async () => {
    // A file-hoisted vi.mock (the repo's usual pattern) would cover all 71
    // tests in this file for this one case's benefit.
    const entryReads = await import('./entry-reads')
    const readLastTurnsSpy = vi.spyOn(entryReads, 'readLastTurns')

    const ctx = await buildContext({
      entries: sixEntries,
      settings: storySettings({ classifierContextEntries: 6 }),
      templateId: TEMPLATE_IDS.perTurnNarrative,
    })

    expect(ctx.lastTurns).toEqual([])
    expect(ctx.worldTimeDeltaBasis).toBe('sinceLastAiReply')
    expect(readLastTurnsSpy).toHaveBeenCalledTimes(1)
    // ctx.lastTurns is gated to [] regardless of read width (see the field comment in
    // generation-context.ts) — the spy call, not the exposed value, is what this case proves.
    expect(readLastTurnsSpy.mock.calls.at(-1)?.[2]).toBeUndefined()
  })
})

describe('buildGenerationContext — worldTimeDeltaBasis', () => {
  const entry = (position: number, kind: StoryEntry['kind'], worldTime: number): StoryEntry => ({
    id: `entry_${position}`,
    branchId: 'b1',
    position,
    kind,
    content: `c${position}`,
    contentTokens: null,
    chapterId: null,
    metadata: { sceneEntities: [], currentLocationId: null, worldTime },
    createdAt: position,
  })

  // The user's action inherited the AI entry's worldTime unchanged, so the time it
  // consumed has not been accounted for anywhere — the delta must include it.
  it('is sinceLastAiReply when the action carries no time of its own', async () => {
    const context = await buildContext({
      entries: [entry(1, 'ai_reply', 300), entry(2, 'user_action', 300)],
    })
    expect(context.worldTimeDeltaBasis).toBe('sinceLastAiReply')
  })

  // The user advanced time on their own action via the world-time footer, so the
  // delta measures from the end of it rather than from the AI entry.
  it('is sinceUserAction when the action already advanced time', async () => {
    const context = await buildContext({
      entries: [entry(1, 'ai_reply', 300), entry(2, 'user_action', 900)],
    })
    expect(context.worldTimeDeltaBasis).toBe('sinceUserAction')
  })

  it('is sinceLastAiReply when the tail is not a user action', async () => {
    const context = await buildContext({
      entries: [entry(1, 'user_action', 300), entry(2, 'ai_reply', 900)],
    })
    expect(context.worldTimeDeltaBasis).toBe('sinceLastAiReply')
  })

  it('is sinceLastAiReply on an opening-only branch', async () => {
    const context = await buildContext({ entries: [entry(1, 'opening', 0)] })
    expect(context.worldTimeDeltaBasis).toBe('sinceLastAiReply')
  })

  // A retro-edit of the AI reply's own footer makes the pair unequal without the action
  // having advanced anything, and inequality alone would read that as sinceUserAction.
  it('is sinceLastAiReply when the action sits BEFORE the reply', async () => {
    const context = await buildContext({
      entries: [entry(1, 'ai_reply', 900), entry(2, 'user_action', 300)],
    })
    expect(context.worldTimeDeltaBasis).toBe('sinceLastAiReply')
  })

  // perTurnNarrative's read is pinned to the floor (generation-context.ts); only the fallback
  // classifier's read grows. resolveWorldTimeDeltaBasis reads .at(-1)/.at(-2), so it lands here.
  it('resolves the same basis on the fallback template at a wide knob', async () => {
    const context = await buildContext({
      entries: [
        entry(1, 'ai_reply', 10),
        entry(2, 'user_action', 10),
        entry(3, 'ai_reply', 20),
        entry(4, 'user_action', 20),
        entry(5, 'ai_reply', 100),
        entry(6, 'user_action', 200),
      ],
      settings: storySettings({ classifierContextEntries: 6 }),
      templateId: TEMPLATE_IDS.piggybackFallbackClassifier,
    })
    expect(context.worldTimeDeltaBasis).toBe('sinceUserAction')
  })
})

describe('buildGenerationContext — location map and held items', () => {
  const ELDRA = 'loc_00000000-0000-4000-8000-000000000a01'
  const PORT = 'loc_00000000-0000-4000-8000-000000000a02'
  const INN = 'loc_00000000-0000-4000-8000-000000000a03'
  const VAULT = 'loc_00000000-0000-4000-8000-000000000a04'
  const KEY = 'item_00000000-0000-4000-8000-000000000b01'
  const SWORD = 'item_00000000-0000-4000-8000-000000000b02'
  const CHEST = 'item_00000000-0000-4000-8000-000000000b03'
  const CHAR_ID_3 = 'char_00000000-0000-4000-8000-0000000000c3'
  const HAND = 'fact_00000000-0000-4000-8000-000000000e01'

  // No global restoreMocks: the templateReads stub below must not leak.
  afterEach(() => {
    vi.restoreAllMocks()
  })

  const base = { description: null, status: 'active', injectionMode: 'auto', createdAt: 1 }
  const place = (id: string, name: string, parent: string | null, over: object = {}) => ({
    ...base,
    id,
    kind: 'location',
    name,
    state: { parent_location_id: parent },
    ...over,
  })
  const thing = (id: string, name: string, at: string | null) => ({
    ...base,
    id,
    kind: 'item',
    name,
    state: { at_location_id: at },
  })
  const person = (
    id: string,
    name: string,
    state: { inventory?: string[]; equipped_items?: string[]; faction_id?: string },
    over: object = {},
  ) => ({
    ...base,
    id,
    kind: 'character',
    name,
    state: { ...emptyEntityState('character'), ...state },
    ...over,
  })
  const floorPlace = (id: string, name: string): EntityRow => ({
    ...entityRow(id, name),
    kind: 'location',
  })
  const floorAt = (id: string, name: string) =>
    retrievalSuccess({ floor: { currentLocation: floorPlace(id, name) } })
  const sceneAt = (currentLocationId: string | null, sceneEntities: string[] = []) =>
    [
      { ...entry('e1', 1, 'one'), metadata: sceneMetadata(currentLocationId, sceneEntities) },
    ] as never[]
  const perTurnPrompt = (ctx: Record<string, unknown>) =>
    renderTemplate(TEMPLATE_IDS.perTurnNarrative, ctx).user
  const readsOnly = async (name: string) => {
    const entryReads = await import('./entry-reads')
    const readSceneSourceSpy = vi.spyOn(entryReads, 'readSceneSource')
    const prompts = await import('@/lib/prompts')
    vi.spyOn(prompts, 'templateReads').mockReturnValue(new Set([name]))
    return readSceneSourceSpy
  }

  it('lists every active and staged place on the branch, nested, with no retrieval', async () => {
    const ctx = await buildContext({
      idMap: seededIdMap(ELDRA, PORT),
      entities: [
        place(ELDRA, 'Eldra', null),
        place(PORT, 'Port Vellis', ELDRA, { status: 'staged' }),
      ],
      retrieval: undefined,
    })
    expect(ctx.locationMap).toEqual([
      { retired: false, id: 'l1', name: 'Eldra', depth: 0, retiredReason: null },
      { retired: false, id: 'l2', name: 'Port Vellis', depth: 1, retiredReason: null },
    ])
  })

  // piggyback.md → What the writer sees: unplaced places follow the tree, in a group of their own.
  it('lists an unplaced place, and what hangs under it, apart from the tree', async () => {
    const ctx = await buildContext({
      idMap: seededIdMap(ELDRA, VAULT, PORT),
      entities: [
        place(ELDRA, 'Eldra', null),
        place(VAULT, 'The Vault', null, { state: { parent_location_id: null, unplaced: true } }),
        place(PORT, 'Port Vellis', VAULT),
      ],
      retrieval: undefined,
    })
    expect(ctx.locationMap).toEqual([
      { retired: false, id: 'l1', name: 'Eldra', depth: 0, retiredReason: null },
    ])
    expect(ctx.locationMapUnplaced).toEqual([
      { retired: false, id: 'l2', name: 'The Vault', depth: 0, retiredReason: null },
      { retired: false, id: 'l3', name: 'Port Vellis', depth: 1, retiredReason: null },
    ])
  })

  it('lists a retired place without an id, with its reason', async () => {
    const ctx = await buildContext({
      idMap: seededIdMap(ELDRA),
      entities: [
        place(ELDRA, 'Eldra', null),
        place(PORT, 'Port Vellis', ELDRA, { status: 'retired', retiredReason: 'burned' }),
      ],
      retrieval: undefined,
    })
    expect(ctx.locationMap).toEqual([
      { retired: false, id: 'l1', name: 'Eldra', depth: 0, retiredReason: null },
      { retired: true, id: null, name: 'Port Vellis', depth: 1, retiredReason: 'burned' },
    ])
  })

  // A retired place is listed by name alone, so it gives a move nothing to name: the lines that
  // point the model at an ID in Places gate on this, not on the lists being non-empty.
  it('reads placesListed false when every listed place is retired, true once one has an id', async () => {
    const retiredOnly = await buildContext({
      idMap: seededIdMap(),
      entities: [place(PORT, 'Port Vellis', null, { status: 'retired', retiredReason: 'burned' })],
      retrieval: undefined,
    })
    expect(retiredOnly.locationMap).toHaveLength(1)
    expect(retiredOnly.placesListed).toBe(false)
    const unplacedOne = await buildContext({
      idMap: seededIdMap(VAULT),
      entities: [
        place(PORT, 'Port Vellis', null, { status: 'retired', retiredReason: 'burned' }),
        place(VAULT, 'The Vault', null, { state: { parent_location_id: null, unplaced: true } }),
      ],
      retrieval: undefined,
    })
    expect(unplacedOne.placesListed).toBe(true)
  })

  it('keeps a disabled place on the map while the scene is there', async () => {
    const ctx = await buildContext({
      idMap: seededIdMap(VAULT),
      entities: [place(VAULT, 'The Vault', null, { injectionMode: 'disabled' })],
      entries: sceneAt(VAULT),
    })
    expect(ctx.locationMap).toEqual([
      { retired: false, id: 'l1', name: 'The Vault', depth: 0, retiredReason: null },
    ])
  })

  // Positive control for the case above: the same place leaves the map once the scene moves.
  it('leaves a disabled place off the map when the scene is elsewhere', async () => {
    const ctx = await buildContext({
      idMap: seededIdMap(VAULT, ELDRA),
      entities: [
        place(VAULT, 'The Vault', null, { injectionMode: 'disabled' }),
        place(ELDRA, 'Eldra', null),
      ],
      entries: sceneAt(ELDRA),
    })
    expect(ctx.locationMap).toEqual([
      { retired: false, id: 'l2', name: 'Eldra', depth: 0, retiredReason: null },
    ])
  })

  // The fallback's reply row can already hold the failed fold's move while the floor, built
  // before the reply, still seats the place `# Current location` shows.
  it('keeps the disabled place the floor seats on the map when the scene row names another', async () => {
    const ctx = await buildContext({
      idMap: seededIdMap(VAULT, ELDRA),
      entities: [
        place(VAULT, 'The Vault', null, { injectionMode: 'disabled' }),
        place(ELDRA, 'Eldra', null),
      ],
      entries: sceneAt(ELDRA),
      retrieval: retrievalSuccess({ floor: { currentLocation: floorPlace(VAULT, 'The Vault') } }),
    })
    expect(ctx.locationMap).toEqual([
      { retired: false, id: 'l2', name: 'Eldra', depth: 0, retiredReason: null },
      { retired: false, id: 'l1', name: 'The Vault', depth: 0, retiredReason: null },
    ])
  })

  // The per-turn planner rebuilds the map's left-out places around this id, unsubstituted.
  it('returns the real id of the location it built the map around', async () => {
    const entities = [
      place(VAULT, 'The Vault', null, { injectionMode: 'disabled' }),
      place(ELDRA, 'Eldra', null),
    ]
    const seated = await buildLoad({
      idMap: seededIdMap(VAULT, ELDRA),
      entities,
      entries: sceneAt(ELDRA),
      retrieval: retrievalSuccess({ floor: { currentLocation: floorPlace(VAULT, 'The Vault') } }),
    })
    expect(seated.mapCurrentLocationId).toBe(VAULT)
    resetPhaseDb(testDb)
    const sceneOnly = await buildLoad({ entities, entries: sceneAt(ELDRA), retrieval: undefined })
    expect(sceneOnly.mapCurrentLocationId).toBe(ELDRA)
  })

  it("names the structural location's listed ancestors, nearest first", async () => {
    const ctx = await buildContext({
      entities: [
        place(ELDRA, 'Eldra', null),
        place(PORT, 'Port Vellis', ELDRA),
        place(INN, 'The Rusty Anchor', PORT),
      ],
      entries: sceneAt(INN),
      retrieval: retrievalSuccess({
        floor: { currentLocation: floorPlace(INN, 'The Rusty Anchor') },
      }),
    })
    expect(ctx.currentLocationChain).toEqual(['Port Vellis', 'Eldra'])
  })

  it('leaves a disabled ancestor out of the chain when only the scene row names it', async () => {
    const ctx = await buildContext({
      entities: [
        place(ELDRA, 'Eldra', null),
        place(PORT, 'Port Vellis', ELDRA, { injectionMode: 'disabled' }),
        place(INN, 'The Rusty Anchor', PORT),
      ],
      entries: sceneAt(PORT),
      retrieval: retrievalSuccess({
        floor: { currentLocation: floorPlace(INN, 'The Rusty Anchor') },
      }),
    })
    expect(ctx.currentLocationChain).toEqual(['Eldra'])
  })

  it('lists the items lying at the structural location, with their views', async () => {
    const ctx = await buildContext({
      idMap: seededIdMap(CHEST),
      entities: [
        place(INN, 'The Rusty Anchor', null),
        {
          ...thing(CHEST, 'the iron chest', INN),
          state: { at_location_id: INN, condition: 'locked' },
        },
      ],
      entries: sceneAt(INN),
      retrieval: floorAt(INN, 'The Rusty Anchor'),
    })
    const items = ctx.looseItems as Record<string, unknown>[]
    expect(items.map((i) => [i.id, i.name])).toEqual([['i1', 'the iron chest']])
    expect(Object.keys(items[0]!).sort()).toEqual([...PROMPT_ENTITY_FIELDS].sort())
    expect((items[0]!.state as ItemStateView).condition).toBe('locked')
  })

  // The views are built over the scene: the active+in-scene invariant seats a disabled item.
  it("shows an in-scene disabled item under its in-scene holder's Holds", async () => {
    const ctx = await buildContext({
      entities: [
        person(CHAR_ID, 'Mara', { inventory: [KEY] }),
        { ...thing(KEY, 'Silver Key', null), injectionMode: 'disabled' },
      ],
      entries: sceneAt(null, [CHAR_ID, KEY]),
    })
    expect(perTurnPrompt(ctx)).toContain('## Mara\nHolds:\n- Silver Key\n')
  })

  // ...and around the place the floor seats, though the scene row has moved on: inside a disabled
  // region, that place alone stays shown.
  it('lists an in-scene item lying where the floor seats the scene only under Here', async () => {
    const ctx = await buildContext({
      entities: [
        place(ELDRA, 'Eldra', null),
        place(PORT, 'Port Vellis', null, { injectionMode: 'disabled' }),
        place(INN, 'The Rusty Anchor', PORT),
        thing(CHEST, 'the iron chest', INN),
      ],
      entries: sceneAt(ELDRA, [CHEST]),
      retrieval: floorAt(INN, 'The Rusty Anchor'),
    })
    const prompt = perTurnPrompt(ctx)
    expect(prompt).toContain('Here:\n- the iron chest\n')
    expect(prompt).not.toContain('## the iron chest')
  })

  it('leaves the chain and the loose items empty without a structural location', async () => {
    const ctx = await buildContext({
      entities: [
        place(ELDRA, 'Eldra', null),
        place(INN, 'The Rusty Anchor', ELDRA),
        thing(CHEST, 'the iron chest', INN),
      ],
      entries: sceneAt(INN),
      retrieval: undefined,
    })
    expect(ctx.currentLocationChain).toEqual([])
    expect(ctx.looseItems).toEqual([])
  })

  it('gives each active in-scene holder its held items, substituted', async () => {
    const ctx = await buildContext({
      idMap: seededIdMap(CHAR_ID, CHAR_ID_2, KEY, SWORD),
      entities: [
        person(CHAR_ID, 'Mara', { inventory: [KEY], equipped_items: [SWORD] }),
        person(CHAR_ID_2, 'Corvin', {}),
        thing(KEY, 'Silver Key', null),
        thing(SWORD, 'worn sword', null),
      ],
      entries: sceneAt(null, [CHAR_ID, CHAR_ID_2]),
    })
    expect(ctx.heldItems).toEqual([
      {
        holderId: 'c1',
        items: [
          { id: 'i1', name: 'Silver Key', equipped: false },
          { id: 'i2', name: 'worn sword', equipped: true },
        ],
      },
    ])
  })

  it('gives no entry to a staged, stateless or off-scene holder', async () => {
    const ctx = await buildContext({
      entities: [
        person(CHAR_ID, 'Mara', { inventory: [KEY] }, { status: 'staged' }),
        { ...base, id: CHAR_ID_2, kind: 'character', name: 'Corvin', state: null },
        person(CHAR_ID_3, 'Ilse', { inventory: [SWORD] }),
        thing(KEY, 'Silver Key', null),
        thing(SWORD, 'worn sword', null),
      ],
      entries: sceneAt(null, [CHAR_ID, CHAR_ID_2]),
    })
    expect(ctx.heldItems).toEqual([])
  })

  it('gives no entry to an in-scene row that is not a character, whatever its state holds', async () => {
    const ctx = await buildContext({
      entities: [
        place(INN, 'The Rusty Anchor', null, {
          state: { parent_location_id: null, inventory: [KEY] },
        }),
        thing(KEY, 'Silver Key', null),
      ],
      entries: sceneAt(INN, [INN]),
    })
    expect(ctx.heldItems).toEqual([])
  })

  it('gives a holder named twice in the scene one entry', async () => {
    const ctx = await buildContext({
      idMap: seededIdMap(CHAR_ID, KEY),
      entities: [person(CHAR_ID, 'Mara', { inventory: [KEY] }), thing(KEY, 'Silver Key', null)],
      entries: sceneAt(null, [CHAR_ID, CHAR_ID]),
    })
    expect(ctx.heldItems).toEqual([
      { holderId: 'c1', items: [{ id: 'i1', name: 'Silver Key', equipped: false }] },
    ])
  })

  it('lists holders in scene order, not entity order', async () => {
    const ctx = await buildContext({
      idMap: seededIdMap(CHAR_ID, CHAR_ID_2, KEY, SWORD),
      entities: [
        person(CHAR_ID, 'Mara', { inventory: [KEY] }),
        person(CHAR_ID_2, 'Corvin', { inventory: [SWORD] }),
        thing(KEY, 'Silver Key', null),
        thing(SWORD, 'worn sword', null),
      ],
      entries: sceneAt(null, [CHAR_ID_2, CHAR_ID]),
    })
    expect((ctx.heldItems as { holderId: string }[]).map((h) => h.holderId)).toEqual(['c2', 'c1'])
  })

  it('reads the scene for a template that names only locationMap', async () => {
    const prompts = await import('@/lib/prompts')
    vi.spyOn(prompts, 'templateReads').mockReturnValue(new Set(['locationMap']))
    const ctx = await buildContext({
      idMap: seededIdMap(VAULT),
      entities: [place(VAULT, 'The Vault', null, { injectionMode: 'disabled' })],
      entries: sceneAt(VAULT),
    })
    expect(ctx.locationMap).toEqual([
      { retired: false, id: 'l1', name: 'The Vault', depth: 0, retiredReason: null },
    ])
  })

  it('reads the scene for a template that names only locationMapUnplaced', async () => {
    const readSceneSourceSpy = await readsOnly('locationMapUnplaced')
    const ctx = await buildContext({
      idMap: seededIdMap(VAULT),
      entities: [
        place(VAULT, 'The Vault', null, {
          injectionMode: 'disabled',
          state: { parent_location_id: null, unplaced: true },
        }),
      ],
      entries: sceneAt(VAULT),
    })
    expect(readSceneSourceSpy).toHaveBeenCalled()
    expect(ctx.locationMapUnplaced).toEqual([
      { retired: false, id: 'l1', name: 'The Vault', depth: 0, retiredReason: null },
    ])
  })

  // An in-scene character's view puts it at the scene's location.
  it('reads the scene for a template that names only entities', async () => {
    const readSceneSourceSpy = await readsOnly('entities')
    const ctx = await buildContext({
      entities: [person(CHAR_ID, 'Mara', {}), place(INN, 'The Rusty Anchor', null)],
      entries: sceneAt(INN, [CHAR_ID]),
    })
    expect(readSceneSourceSpy).toHaveBeenCalled()
    const [mara] = ctx.entities as { state: CharacterStateView }[]
    expect(mara!.state.location?.name).toBe('The Rusty Anchor')
  })

  // A place the classifier named in the scene is seated by the invariant, disabled or not.
  it('reads the scene for a template that names only structuralLocation', async () => {
    const readSceneSourceSpy = await readsOnly('structuralLocation')
    const ctx = await buildContext({
      entities: [
        place(PORT, 'Port Vellis', null, { injectionMode: 'disabled' }),
        place(INN, 'The Rusty Anchor', PORT),
      ],
      entries: sceneAt(INN, [PORT]),
      retrieval: floorAt(INN, 'The Rusty Anchor'),
    })
    expect(readSceneSourceSpy).toHaveBeenCalled()
    const { state } = ctx.structuralLocation as { state: LocationStateView }
    expect(state.parent?.name).toBe('Port Vellis')
  })

  // A disabled member counts only while the invariant seats them in the scene.
  it.each([
    ['structuralPinnedEntities', 'alwaysEntities'],
    ['structuralSceneFactions', 'sceneFactions'],
  ] as const)('reads the scene for a template that names only %s', async (name, seat) => {
    const readSceneSourceSpy = await readsOnly(name)
    const ctx = await buildContext({
      entities: [
        person(CHAR_ID, 'Mara', { faction_id: HAND }, { injectionMode: 'disabled' }),
        { ...base, id: HAND, kind: 'faction', name: 'The Silver Hand', state: {} },
      ],
      entries: sceneAt(null, [CHAR_ID]),
      retrieval: retrievalSuccess({
        floor: { [seat]: [{ ...entityRow(HAND, 'The Silver Hand'), kind: 'faction' }] },
      }),
    })
    expect(readSceneSourceSpy).toHaveBeenCalled()
    const [hand] = ctx[name] as { state: FactionStateView }[]
    expect(hand!.state.members.map((m) => m.name)).toEqual(['Mara'])
  })

  it('reads the scene for a template that names only looseItems', async () => {
    const readSceneSourceSpy = await readsOnly('looseItems')
    const ctx = await buildContext({
      entities: [
        place(INN, 'The Rusty Anchor', null),
        { ...thing(CHEST, 'the iron chest', INN), injectionMode: 'disabled' },
      ],
      entries: sceneAt(INN, [CHEST]),
      retrieval: floorAt(INN, 'The Rusty Anchor'),
    })
    expect(readSceneSourceSpy).toHaveBeenCalled()
    expect((ctx.looseItems as { name: string }[]).map((i) => i.name)).toEqual(['the iron chest'])
  })

  it('reads the scene for a template that names only heldItems', async () => {
    const entryReads = await import('./entry-reads')
    const readSceneSourceSpy = vi.spyOn(entryReads, 'readSceneSource')
    const prompts = await import('@/lib/prompts')
    vi.spyOn(prompts, 'templateReads').mockReturnValue(new Set(['heldItems']))

    const ctx = await buildContext({
      idMap: seededIdMap(CHAR_ID, KEY),
      entities: [person(CHAR_ID, 'Mara', { inventory: [KEY] }), thing(KEY, 'Silver Key', null)],
      entries: sceneAt(null, [CHAR_ID]),
    })

    expect(readSceneSourceSpy).toHaveBeenCalled()
    expect(ctx.heldItems).toEqual([
      { holderId: 'c1', items: [{ id: 'i1', name: 'Silver Key', equipped: false }] },
    ])
  })

  // piggyback.md → Trailing block format: a condition may name only a row shown with its state.
  it('returns the ids the prompt shows with their state, real and outside the context', async () => {
    const load = await buildLoad({
      entities: [
        place(ELDRA, 'Eldra', null),
        place(INN, 'The Rusty Anchor', ELDRA),
        place(VAULT, 'The Vault', ELDRA),
        person(CHAR_ID, 'Mara', { inventory: [KEY] }),
        person(CHAR_ID_2, 'Corvin', { inventory: [SWORD] }),
        person(CHAR_ID_3, 'Ilse', {}, { status: 'staged' }),
        thing(KEY, 'Silver Key', null),
        thing(SWORD, 'worn sword', null),
        thing(CHEST, 'the iron chest', INN),
      ],
      entries: sceneAt(INN, [CHAR_ID, CHAR_ID_3]),
      retrieval: retrievalSuccess({
        floor: {
          currentLocation: floorPlace(INN, 'The Rusty Anchor'),
          alwaysEntities: [floorPlace(ELDRA, 'Eldra')],
        },
      }),
    })
    // Mara in the scene, the place it is at, her key, the chest lying there, the pinned Eldra. Not
    // Corvin (off the scene) or his sword, the staged Ilse, or the Vault (on the map by name only).
    expect([...load.stateShownIds].sort()).toEqual([CHAR_ID, INN, KEY, CHEST, ELDRA].sort())
    expect(load.context).not.toHaveProperty('stateShownIds')
  })

  it('counts a ranked row and a scene faction as shown with their state', async () => {
    const ranked = {
      ...candidate('entity', VAULT, 'The Vault'),
      entity: {
        kind: 'location' as const,
        name: 'The Vault',
        description: null,
        status: 'active' as const,
        state: emptyEntityView('location'),
      },
    }
    const load = await buildLoad({
      entities: [
        place(VAULT, 'The Vault', null),
        { ...base, id: HAND, kind: 'faction', name: 'The Silver Hand', state: {} },
      ],
      retrieval: retrievalSuccess({
        selected: { entities: [ranked] },
        floor: { sceneFactions: [{ ...entityRow(HAND, 'The Silver Hand'), kind: 'faction' }] },
      }),
    })
    expect([...load.stateShownIds].sort()).toEqual([HAND, VAULT].sort())
  })

  // macro_entity_state: a character shown with state lists each item it holds with its condition.
  it("counts an off-scene pinned character's held items as shown with their state", async () => {
    const load = await buildLoad({
      entities: [
        person(CHAR_ID_2, 'Corvin', { inventory: [SWORD] }),
        thing(SWORD, 'worn sword', null),
      ],
      retrieval: retrievalSuccess({ floor: { alwaysEntities: [entityRow(CHAR_ID_2, 'Corvin')] } }),
    })
    expect(perTurnPrompt(load.context as Record<string, unknown>)).toContain('worn sword')
    expect([...load.stateShownIds].sort()).toEqual([CHAR_ID_2, SWORD].sort())
  })

  it("counts a named character's held items as shown with their state", async () => {
    const load = await buildLoad({
      templateId: TEMPLATE_IDS.piggybackFallbackClassifier,
      entities: [
        person(CHAR_ID_2, 'Corvin', { inventory: [SWORD] }, { keywords: [] }),
        thing(SWORD, 'worn sword', null),
      ],
      entries: [
        { ...entry('e1', 1, 'Corvin waved his sword.'), metadata: sceneMetadata(null, []) },
      ] as never[],
    })
    expect((load.context.namedCharacters as { name: string }[]).map((c) => c.name)).toEqual([
      'Corvin',
    ])
    expect([...load.stateShownIds].sort()).toEqual([CHAR_ID_2, SWORD].sort())
  })
})

describe('buildGenerationContext — entity state', () => {
  // No global restoreMocks: the templateReads stub below must not leak.
  afterEach(() => {
    vi.restoreAllMocks()
  })

  const KAEL = 'char_00000000-0000-4000-8000-0000000000f1'
  const MIRA = 'char_00000000-0000-4000-8000-0000000000f2'
  const ORIN = 'char_00000000-0000-4000-8000-0000000000f3'
  const HAND = 'fact_00000000-0000-4000-8000-0000000000f4'
  const SEFA = 'char_00000000-0000-4000-8000-0000000000f5'
  const DAL = 'char_00000000-0000-4000-8000-0000000000f6'

  const person = (id: string, name: string, state: object = {}, over: object = {}) => ({
    id,
    kind: 'character',
    name,
    description: null,
    status: 'active',
    injectionMode: 'auto',
    keywords: [],
    createdAt: 1,
    state: { ...emptyEntityState('character'), ...state },
    ...over,
  })
  const hand = {
    id: HAND,
    kind: 'faction',
    name: 'The Silver Hand',
    description: null,
    status: 'active',
    injectionMode: 'auto',
    createdAt: 1,
    state: { agenda: ['take the port'] },
  }
  const sceneOf = (sceneEntities: string[], ...prose: string[]) =>
    prose.map((content, i) => ({
      ...entry(`e${i + 1}`, i + 1, content),
      metadata: sceneMetadata(null, sceneEntities),
    })) as never[]

  it('gives every entity its state view, never the stored column', async () => {
    const ctx = await buildContext({
      idMap: seededIdMap(KAEL, HAND),
      entities: [
        person(KAEL, 'Kael', {
          faction_id: HAND,
          lastSeenAt: { entryId: 'entry_seen', locationId: null, worldTime: 3 },
        }),
        hand,
      ],
    })
    const [kael] = ctx.entities as { state: CharacterStateView }[]
    expect(Object.keys(kael!.state).sort()).toEqual(
      Object.keys(emptyEntityView('character')).sort(),
    )
    // References are entity ids, so substitution turns them into placeholders too.
    expect(kael!.state.faction).toEqual({ id: 'f1', name: 'The Silver Hand', status: 'active' })
    expect(JSON.stringify(ctx)).not.toContain('entry_seen')
  })

  // architecture.md → Entity state on the template surface: what's measured and what's rendered
  // come from one object, so a ranked row never takes a view rebuilt from the store.
  it('hands a ranked row the view it was measured with, not one rebuilt from the store', async () => {
    const empty = emptyEntityView('character')
    const measured: CharacterStateView = {
      ...empty,
      visual: { ...empty.visual, attire: 'a cloak' },
    }
    const ranked = {
      ...candidate('entity', KAEL, 'Kael'),
      entity: {
        kind: 'character' as const,
        name: 'Kael',
        description: 'A smuggler.',
        status: 'active' as const,
        state: measured,
      },
    }
    const ctx = await buildContext({
      idMap: seededIdMap(KAEL),
      entities: [person(KAEL, 'Kael', { visual: { attire: 'noble robes' } })],
      retrieval: retrievalSuccess({ selected: { entities: [ranked] } }),
    })
    const [row] = ctx.retrievedEntities as Record<string, unknown>[]
    expect((row!.state as CharacterStateView).visual.attire).toBe('a cloak')
    expect(Object.keys(row!).sort()).toEqual([
      'description',
      'displayName',
      'id',
      'kind',
      'name',
      'renderedText',
      'state',
      'status',
    ])
    expect(row!.description).toBe('A smuggler.')
  })

  it("passes the floor's scene factions through with their views", async () => {
    const ctx = await buildContext({
      idMap: seededIdMap(HAND),
      entities: [hand],
      retrieval: retrievalSuccess({
        floor: { sceneFactions: [{ ...entityRow(HAND, 'The Silver Hand'), kind: 'faction' }] },
      }),
    })
    const [faction] = ctx.structuralSceneFactions as Record<string, unknown>[]
    expect(faction!.id).toBe('f1')
    expect((faction!.state as { agenda: string[] }).agenda).toEqual(['take the port'])
  })

  describe('namedCharacters', () => {
    const readsNamed = async () => {
      const prompts = await import('@/lib/prompts')
      // The fallback reads lastTurns too, over a window wider than the pair the names come from.
      vi.spyOn(prompts, 'templateReads').mockReturnValue(new Set(['namedCharacters', 'lastTurns']))
    }
    const namesOf = (ctx: Record<string, unknown>) =>
      (ctx.namedCharacters as { name: string }[]).map((c) => c.name)

    it('lists the characters the last two entries name, by name or keyword', async () => {
      await readsNamed()
      const ctx = await buildContext({
        entities: [
          person(MIRA, 'Mira'),
          person(ORIN, 'Orin', {}, { keywords: ['the ferryman'], status: 'staged' }),
          person(DAL, 'Dalen'),
        ],
        entries: sceneOf([], 'Dalen left at dawn.', 'Mira waved.', 'The ferryman poled closer.'),
        settings: storySettings({ classifierContextEntries: 5 }),
      })
      expect(ctx.lastTurns).toHaveLength(3)
      expect(namesOf(ctx)).toEqual(['Mira', 'Orin'])
      const [mira] = ctx.namedCharacters as Record<string, unknown>[]
      expect(Object.keys(mira!).sort()).toEqual([...PROMPT_ENTITY_FIELDS].sort())
    })

    it('leaves out characters shown with state elsewhere, disabled ones and other kinds', async () => {
      await readsNamed()
      const ctx = await buildContext({
        idMap: seededIdMap(KAEL, MIRA, SEFA),
        entities: [
          person(KAEL, 'Kael'),
          person(MIRA, 'Mira'),
          person(SEFA, 'Sefa', {}, { injectionMode: 'disabled' }),
          person(DAL, 'Dalen', {}, { status: 'retired' }),
          person(ORIN, 'Orin'),
          { ...hand, name: 'Hand' },
        ],
        entries: sceneOf([KAEL], 'Kael, Mira, Sefa, Dalen, Orin and the Hand.'),
        retrieval: retrievalSuccess({
          selected: { entities: [candidate('entity', MIRA, 'Mira')] },
        }),
      })
      // Positive control: a character only the turn names is still listed.
      expect(namesOf(ctx)).toEqual(['Orin'])
    })

    it('leaves out a pinned character the turn names', async () => {
      await readsNamed()
      const ctx = await buildContext({
        entities: [person(KAEL, 'Kael', {}, { injectionMode: 'always' }), person(DAL, 'Dalen')],
        entries: sceneOf([], 'Kael and Dalen row out.'),
        retrieval: retrievalSuccess({ floor: { alwaysEntities: [entityRow(KAEL, 'Kael')] } }),
      })
      expect(namesOf(ctx)).toEqual(['Dalen'])
    })

    // `# In scene` shows only its active rows; a staged one there has no state on show.
    it('lists a staged character the scene names', async () => {
      await readsNamed()
      const ctx = await buildContext({
        entities: [person(ORIN, 'Orin', {}, { status: 'staged' })],
        entries: sceneOf([ORIN], 'Orin poled closer.'),
      })
      expect(namesOf(ctx)).toEqual(['Orin'])
    })

    it('names no one only a persisted trailing block names', async () => {
      await readsNamed()
      const ctx = await buildContext({
        entities: [person(MIRA, 'Mira'), person(ORIN, 'Orin')],
        entries: sceneOf(
          [],
          'Mira waved.\n<state><summary>Orin waits by the gate</summary></state>',
        ),
      })
      expect(namesOf(ctx)).toEqual(['Mira'])
    })

    it('reads the turns for a template that names it without lastTurns', async () => {
      const prompts = await import('@/lib/prompts')
      vi.spyOn(prompts, 'templateReads').mockReturnValue(new Set(['namedCharacters']))
      const ctx = await buildContext({
        entities: [person(MIRA, 'Mira')],
        entries: sceneOf([], 'Mira waved.'),
      })
      expect(ctx.lastTurns).toEqual([])
      expect(namesOf(ctx)).toEqual(['Mira'])
    })

    it('lists them by name the way every other prompt list sorts, not by code unit', async () => {
      await readsNamed()
      const ctx = await buildContext({
        entities: [person(MIRA, 'Zed'), person(ORIN, 'alice')],
        entries: sceneOf([], 'Zed and alice wave.'),
      })
      expect(namesOf(ctx)).toEqual(['alice', 'Zed'])
    })

    it('is empty for a template that does not read it', async () => {
      const ctx = await buildContext({
        entities: [person(MIRA, 'Mira')],
        entries: sceneOf([], 'Mira waved.'),
      })
      expect(ctx.namedCharacters).toEqual([])
    })
  })
})

// architecture.md → System and user halves: every history marks where the lead changes, walked
// from the lead the prompt names; a mark's id is the roster's placeholder, never the raw stamp.
describe('buildGenerationContext — lead marks', () => {
  const JORIN = 'char_00000000-0000-4000-8000-0000000000c1'
  const MARA = 'char_00000000-0000-4000-8000-0000000000c2'
  const GONE = 'char_00000000-0000-4000-8000-0000000000c9'
  // keywords and state: the fallback's named-characters read and the entity views walk both.
  const character = (id: string, name: string, over: object = {}) => ({
    id,
    kind: 'character',
    name,
    description: null,
    status: 'active',
    injectionMode: 'auto',
    isLead: 0,
    keywords: [],
    state: emptyEntityState('character'),
    ...over,
  })
  // The roster numbers Jorin, the lead, c1 and Mara c2.
  const CAST = [character(JORIN, 'Jorin', { isLead: 1 }), character(MARA, 'Mara\nof the Well')]
  // Every turn in the buffer and in lastTurns.
  const WIDE = storySettings({
    partialChapterBuffer: 10,
    protectedBuffer: 0,
    classifierContextEntries: 10,
  })
  const FALLBACK = TEMPLATE_IDS.piggybackFallbackClassifier

  /** One turn per stamp, in position order, odd positions replies; undefined = unstamped. */
  const stampedTurns = (...stamps: (string | undefined)[]): StoryEntry[] =>
    stamps.map((leadId, i) => ({
      id: `entry_${i + 1}`,
      branchId: 'b1',
      position: i + 1,
      kind: i % 2 === 0 ? 'ai_reply' : 'user_action',
      content: `turn ${i + 1}`,
      contentTokens: null,
      chapterId: null,
      metadata: {
        sceneEntities: [],
        currentLocationId: null,
        worldTime: i,
        ...(leadId === undefined ? {} : { leadId }),
      },
      createdAt: i + 1,
    }))

  /** A turn as the context projects it, with no `leadMark` key. */
  const projected = (position: number) => ({
    position,
    kind: position % 2 === 1 ? 'ai_reply' : 'user_action',
    content: `turn ${position}`,
  })
  const marked = (position: number, leadMark: object) => ({ ...projected(position), leadMark })

  // toStrictEqual throughout: an unmarked turn must lack the key, not hold it undefined.
  it('marks no entry and no last turn when every stamp is the named lead', async () => {
    const entries = stampedTurns(JORIN, JORIN, JORIN)
    const narrative = await buildContext({ entities: CAST, entries, settings: WIDE })
    const fallback = await buildContext({
      entities: CAST,
      entries,
      settings: WIDE,
      templateId: FALLBACK,
    })

    expect(narrative.entries).toStrictEqual([projected(1), projected(2), projected(3)])
    expect(fallback.lastTurns).toStrictEqual([projected(1), projected(2), projected(3)])
  })

  it("marks each run's first turn with the placeholder the roster gives its lead", async () => {
    const ctx = await buildContext({
      entities: CAST,
      entries: stampedTurns(MARA, MARA, JORIN, JORIN),
      settings: WIDE,
    })

    expect(ctx.entries).toStrictEqual([
      marked(1, { id: 'c2', name: 'Mara of the Well' }),
      projected(2),
      marked(3, { id: 'c1', name: 'Jorin' }),
      projected(4),
    ])
    // Walked after the roster, so Mara keeps the number `entities` gives her.
    expect((ctx.entities as { id: string; name: string }[]).map((e) => [e.id, e.name])).toEqual([
      ['c1', 'Jorin'],
      ['c2', 'Mara\nof the Well'],
    ])
    expect(ctx.lead).toEqual({ id: 'c1', name: 'Jorin' })
  })

  it('walks lastTurns on its own, so a window that opens on the named lead carries no mark', async () => {
    const entries = stampedTurns(MARA, JORIN, JORIN, JORIN)
    const narrative = await buildContext({ entities: CAST, entries, settings: WIDE })
    const narrow = await buildContext({
      entities: CAST,
      entries,
      settings: storySettings({ ...WIDE, classifierContextEntries: 3 }),
      templateId: FALLBACK,
    })

    expect(narrative.entries).toStrictEqual([
      marked(1, { id: 'c2', name: 'Mara of the Well' }),
      marked(2, { id: 'c1', name: 'Jorin' }),
      projected(3),
      projected(4),
    ])
    expect(narrow.lastTurns).toStrictEqual([projected(2), projected(3), projected(4)])
  })

  // A Set as lead with no turn since: the history ends under the former lead, not the named one.
  it('walks lastTurns from the named lead after a switch with no turn since', async () => {
    const entries = stampedTurns(MARA, MARA, MARA, MARA)
    const narrative = await buildContext({ entities: CAST, entries, settings: WIDE })
    const narrow = await buildContext({
      entities: CAST,
      entries,
      settings: storySettings({ ...WIDE, classifierContextEntries: 3 }),
      templateId: FALLBACK,
    })

    expect(narrative.entries).toStrictEqual([
      marked(1, { id: 'c2', name: 'Mara of the Well' }),
      projected(2),
      projected(3),
      projected(4),
    ])
    expect(narrow.lastTurns).toStrictEqual([
      marked(2, { id: 'c2', name: 'Mara of the Well' }),
      projected(3),
      projected(4),
    ])
  })

  // The fallback splits lastTurns into earlier turns and the action-plus-reply pair; the list is
  // walked once, so a run reaching into the pair is marked where it starts and not again.
  it('marks a run that reaches into the action-plus-reply pair once', async () => {
    const ctx = await buildContext({
      entities: CAST,
      entries: stampedTurns(MARA, JORIN, JORIN, JORIN),
      settings: WIDE,
      templateId: FALLBACK,
    })

    expect(ctx.lastTurns).toStrictEqual([
      marked(1, { id: 'c2', name: 'Mara of the Well' }),
      marked(2, { id: 'c1', name: 'Jorin' }),
      projected(3),
      projected(4),
    ])
  })

  it('gives a deleted former lead { gone }, and allocates no placeholder for its id', async () => {
    const load = await buildLoad({
      entities: CAST,
      entries: stampedTurns(GONE, GONE, JORIN),
      settings: WIDE,
    })

    expect(load.context.entries).toStrictEqual([
      marked(1, { gone: true }),
      projected(2),
      marked(3, { id: 'c1', name: 'Jorin' }),
    ])
    expect(load.idMap.getPlaceholderFor(GONE)).toBeUndefined()
  })

  it('gives a run written with no lead { none }', async () => {
    const ctx = await buildContext({
      entities: CAST,
      entries: stampedTurns(undefined, JORIN, JORIN),
      settings: WIDE,
    })

    expect(ctx.entries).toStrictEqual([
      marked(1, { none: true }),
      marked(2, { id: 'c1', name: 'Jorin' }),
      projected(3),
    ])
  })

  // A retired former lead still names a row, so its mark carries the roster's placeholder.
  it('marks a retired former lead by its placeholder', async () => {
    const cast = [
      character(JORIN, 'Jorin', { isLead: 1 }),
      character(MARA, 'Mara', { status: 'retired' }),
    ]
    const ctx = await buildContext({
      entities: cast,
      entries: stampedTurns(MARA, JORIN),
      settings: WIDE,
    })

    expect(ctx.entries).toStrictEqual([
      marked(1, { id: 'c2', name: 'Mara' }),
      marked(2, { id: 'c1', name: 'Jorin' }),
    ])
  })

  // No lead today, its older turns stamped under one: the walk starts from none.
  it('walks from no lead on a branch with none', async () => {
    const ctx = await buildContext({
      entities: [character(MARA, 'Mara')],
      entries: stampedTurns(MARA, MARA),
      settings: WIDE,
    })

    expect(ctx.lead).toBeNull()
    expect(ctx.entries).toStrictEqual([marked(1, { id: 'c1', name: 'Mara' }), projected(2)])
  })

  it('documents leadMark on entries and lastTurns, and the lead as the flag reads it', () => {
    const def = (name: string) => VARIABLES.generationContext.find((v) => v.name === name)
    expect(def('entries')?.infoFields?.map((f) => f.name)).toContain('leadMark')
    expect(def('lastTurns')?.infoFields?.map((f) => f.name)).toContain('leadMark')
    expect(def('lead')?.description).not.toContain('dangles')
  })
})

// The transform alone, over rows its caller read: a story that isn't open assembles as an open one.
describe('assembleGenerationContext', () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  const MARA = 'char_00000000-0000-4000-8000-00000000c001'
  const JORIN = 'char_00000000-0000-4000-8000-00000000c002'
  const HAND = 'fact_00000000-0000-4000-8000-00000000c003'
  const ELDRA = 'loc_00000000-0000-4000-8000-00000000c004'
  const INN = 'loc_00000000-0000-4000-8000-00000000c005'
  const KEY = 'item_00000000-0000-4000-8000-00000000c006'
  const CHEST = 'item_00000000-0000-4000-8000-00000000c007'

  const row = (over: Parameters<typeof makeEntity>[0]): Entity =>
    makeEntity({ branchId: 'b1', ...over })
  const CAST = [
    row({
      id: MARA,
      kind: 'character',
      name: 'Mara',
      isLead: 1,
      state: { ...emptyEntityState('character'), faction_id: HAND, inventory: [KEY] },
    }),
    row({ id: JORIN, kind: 'character', name: 'Jorin' }),
    row({ id: HAND, kind: 'faction', name: 'The Silver Hand' }),
    row({ id: ELDRA, kind: 'location', name: 'Eldra', state: { parent_location_id: null } }),
    row({ id: INN, kind: 'location', name: 'The Anchor', state: { parent_location_id: ELDRA } }),
    row({ id: KEY, kind: 'item', name: 'Silver Key', state: { at_location_id: null } }),
    row({ id: CHEST, kind: 'item', name: 'the iron chest', state: { at_location_id: INN } }),
  ]

  // The opening was written under Jorin, so the history carries a lead mark.
  const turn = (
    position: number,
    kind: StoryEntry['kind'],
    content: string,
    leadId: string,
  ): StoryEntry => ({
    id: `entry_${position}`,
    branchId: 'b1',
    position,
    kind,
    content,
    contentTokens: position === 1 ? 12 : null,
    chapterId: null,
    metadata: { sceneEntities: [MARA], currentLocationId: INN, worldTime: position * 60, leadId },
    createdAt: position,
  })
  const TURNS = [
    turn(1, 'opening', 'The tide is out, and the inn stands open.', JORIN),
    turn(2, 'ai_reply', 'Mara counts the boats from the doorway.', MARA),
    turn(3, 'user_action', 'I try the key in the chest.', MARA),
  ]

  const FLOOR = retrievalSuccess({
    floor: {
      sceneEntities: [entityRow(MARA, 'Mara')],
      currentLocation: { ...entityRow(INN, 'The Anchor'), kind: 'location' },
      sceneFactions: [{ ...entityRow(HAND, 'The Silver Hand'), kind: 'faction' }],
      activeThreads: [threadRow(THR_ID, 'Find the heir')],
      alwaysEntities: [entityRow(JORIN, 'Jorin')],
      alwaysLore: [loreRow(LORE_ID, 'The Compact')],
    },
  })
  const WIDE = storySettings({ partialChapterBuffer: 10, protectedBuffer: 0 })
  const FLAGS = { piggybackFires: true, suggestionsFire: true, priceHistory: true }

  async function assembled(entities: Entity[], retrieval: RetrievalSuccess | undefined) {
    const { assembleGenerationContext, readGenerationSources } =
      await import('./generation-context')
    const templateId = TEMPLATE_IDS.perTurnNarrative
    const sources = await readGenerationSources(testDb.db, {
      branchId: 'b1',
      settings: WIDE,
      templateId,
    })
    return assembleGenerationContext(
      {
        ...sources,
        definition: definition as never,
        settings: WIDE,
        entities,
        lead: resolveLead(new Map(entities.map((e) => [e.id, e])), 'b1'),
        idMap: new IdBiMap(),
        retrieval,
      },
      { templateId, ...FLAGS },
    )
  }

  it.each<[string, RetrievalSuccess | undefined]>([
    ['over a floor', FLOOR],
    ['with no retrieval', undefined],
  ])('gives what the builder gives %s, with every store empty', async (_label, retrieval) => {
    const built = await buildLoad({
      entities: CAST,
      entries: TURNS,
      settings: WIDE,
      retrieval,
      ...FLAGS,
    })
    currentStoryStore.__reset()
    entitiesStore.__reset()

    const alone = await assembled(CAST, retrieval)

    expect({ ok: true, ...alone }).toStrictEqual(built)
    expect(Object.keys(built).sort()).toEqual([
      'context',
      'historyProse',
      'idMap',
      'injectedHappenings',
      'leadId',
      'mapCurrentLocationId',
      'ok',
      'stateShownIds',
    ])
    expect(alone.leadId).toBe(MARA)
    expect(alone.context.entities).toHaveLength(CAST.length)
    expect(alone.context.entries).toHaveLength(TURNS.length)
    expect(alone.context.structuralLocation?.name ?? null).toBe(
      retrieval === undefined ? null : 'The Anchor',
    )
    for (const key of RETRIEVED_KEYS) expect(alone.context[key]).toEqual([])
  })

  // Estimates run the assembly outside any turn, so a double it logged would repeat with each one.
  it('leaves a double lead for the builder to log', async () => {
    const error = vi.spyOn(logger, 'error').mockImplementation(() => {})
    const flagged = CAST.map((e) => (e.kind === 'character' ? { ...e, isLead: 1 as const } : e))

    await buildLoad({ entities: flagged, entries: TURNS, settings: WIDE })
    expect(error).toHaveBeenCalledExactlyOnceWith('pipeline.lead_double', {
      site: 'generation-context',
      branchId: 'b1',
      ids: [MARA, JORIN],
    })

    error.mockClear()
    const { context } = await assembled(flagged, undefined)
    expect(context.lead).toBeNull()
    expect(error).not.toHaveBeenCalled()
  })
})
