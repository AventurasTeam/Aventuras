import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

import type { CallRetryError, generateStructured } from '@/lib/ai'
import { runProviderCall } from '@/lib/ai/transport/provider-call'
import type { ChapterPartCut } from '@/lib/chapters'
import {
  STORY_SETTINGS_DEFAULTS,
  type Entity,
  type StoryEntry,
  type Thread,
  type ThreadStatus,
} from '@/lib/db'
import { logger } from '@/lib/diagnostics'
import {
  appSettingsStore,
  chaptersStore,
  currentStoryStore,
  entitiesStore,
  hydrateAppSettings,
  resetAllStores,
  threadsStore,
  type StoreChapter,
} from '@/lib/stores'

import { createPhaseDb, hydrateEntries, resetPhaseDb, type PhaseDb } from './__tests__/phase-db'
import {
  providerReply,
  realGenerateStructured,
  stallEachAttempt,
  timedOut,
} from './__tests__/stalled-provider'
import {
  CLOSE_METADATA_SITE,
  readCloseRangeEntries,
  readMetadataInputs,
  REGEN_METADATA_SITE,
  requestChapterMetadata,
  type MetadataCallSite,
} from './chapter-close-metadata-call'
import {
  chapterMetadataSchema,
  chapterPartSummarySchema,
  type ChapterMetadata,
} from './chapter-metadata-schema'
import type { CloseRange } from './intermediates'
import { phaseContextFor } from '../__tests__/phase-context'
import type { PhaseContext, PhaseEmittedEvent, PipelineError } from '../types'

const { generateStructuredMock } = vi.hoisted(() => ({
  generateStructuredMock: vi.fn<typeof generateStructured>(),
}))

vi.mock('@/lib/ai', async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>()
  return { ...actual, generateStructured: generateStructuredMock }
})

vi.mock('@/lib/ai/transport/provider-call', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  runProviderCall: vi.fn(),
}))

const DEFINITION = {
  mode: 'adventure' as const,
  narration: 'second' as const,
  genre: { label: 'Fantasy', promptBody: '' },
  tone: { label: 'Wry', promptBody: '' },
  setting: 'A drowned coast of salt marsh and broken keeps.',
  calendarSystemId: 'gregorian',
  worldTimeOrigin: { year: 0 },
}

function row(
  id: string,
  position: number,
  kind: StoryEntry['kind'],
  content: string,
  over: Partial<StoryEntry> = {},
): StoryEntry {
  return {
    id,
    branchId: 'b1',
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

// Prose, as a real close reads it.
const ENTRIES: StoryEntry[] = [
  row(
    'e1',
    1,
    'opening',
    'The marsh road ended at a wall of black water, and the drowned keep leaned out of the fog beyond it.',
  ),
  row('e2', 2, 'user_action', 'I wade in, holding the sigil above my head.'),
  row(
    'e3',
    3,
    'ai_reply',
    'The cold takes your breath at once. Halfway across, the current tugs the sigil from your fingers, and it is gone.\n<state><summary>The sigil is lost</summary></state>',
  ),
  row('s4', 4, 'system', 'The classifier could not read this turn.'),
  row('e5', 5, 'user_action', 'I climb out on the far bank and look for Mora.'),
  row(
    'e6',
    6,
    'ai_reply',
    'Mora is waiting by the ford with a shuttered lantern. She asks where the sigil is, and you have no answer for her.',
  ),
  row('e7', 7, 'user_action', 'I tell her the truth.'),
  row('e8', 8, 'ai_reply', 'She laughs, not kindly, and turns toward the keep.'),
]

const OTHER_BRANCH = row(
  'x2',
  2,
  'ai_reply',
  'On another branch entirely, nobody crossed the marsh at all.',
  { branchId: 'b2' },
)

const RANGE: CloseRange = {
  chapterId: 'chap_11111111-1111-4111-8111-111111111111',
  startEntryId: 'e1',
  endEntryId: 'e6',
}

const REPLY: ChapterMetadata = {
  title: 'The Ford at Dusk',
  summary:
    'You waded the marsh and lost the sigil to the current. Mora met you at the ford, and you had no answer for her.',
  theme: 'loss',
  keywords: ['Mora', 'the ford', 'the sigil'],
}

// One cut over the range, as the metadata phase stores a chapter that fits.
const ONE_PART: readonly ChapterPartCut[] = [
  { part: 1, startEntryId: 'e1', endEntryId: 'e6', tokens: 0 },
]

// The range's rows are e1, e2, e3, e5 and e6 (s4 is a system row): cut e1–e2, e3, then e5–e6.
const THREE_PARTS: readonly ChapterPartCut[] = [
  { part: 1, startEntryId: 'e1', endEntryId: 'e2', tokens: 0 },
  { part: 2, startEntryId: 'e3', endEntryId: 'e3', tokens: 0 },
  { part: 3, startEntryId: 'e5', endEntryId: 'e6', tokens: 0 },
]

const SCHEMA_MISS = "the reply doesn't fit its schema: title: expected string, received undefined"

const PART_SUMMARIES = [
  'You reach the end of the marsh road and wade in with the sigil held high.',
  'The current tears the sigil from your hand halfway across.',
  'Mora meets you at the ford and asks for the sigil you no longer have.',
]

const MERGED: ChapterMetadata = {
  title: 'The Lost Sigil',
  summary:
    'You waded the marsh and lost the sigil to the current. Mora met you at the ford, and you had nothing to show her.',
  theme: 'loss',
  keywords: ['Mora', 'the sigil', 'the ford'],
}

// Part calls answer PART_SUMMARIES in turn, padded, and the merge MERGED with a padded title;
// `failPart` fails that part's call, `failMerge` the merge, and `onPart` runs as a part's call does.
function answerParts(
  over: { failPart?: number; failMerge?: boolean; onPart?: (part: number) => void } = {},
): void {
  let part = 0
  generateStructuredMock.mockImplementation(async (_target, _prompt, schema) => {
    if (schema === chapterPartSummarySchema) {
      part++
      over.onPart?.(part)
      if (over.failPart === part)
        return {
          status: 'failed',
          error: { tier: 'provider', reason: 'network', detail: 'ECONNRESET' },
          recoverable: [],
        } as never
      return {
        status: 'ok',
        value: { summary: ` ${PART_SUMMARIES[part - 1]}\n` },
        recoverable: [],
      } as never
    }
    if (over.failMerge)
      return {
        status: 'failed',
        error: { tier: 'parse', detail: SCHEMA_MISS, attempt: 3 },
        recoverable: [],
      } as never
    return {
      status: 'ok',
      value: { ...MERGED, title: `  ${MERGED.title} ` },
      recoverable: [],
    } as never
  })
}

// Which call each was: a part's summary or the whole chapter's metadata (one part, or the merge).
const callKinds = (): string[] =>
  generateStructuredMock.mock.calls.map(([, , schema]) =>
    schema === chapterPartSummarySchema
      ? 'part'
      : schema === chapterMetadataSchema
        ? 'chapter'
        : 'other',
  )

function thread(id: string, title: string, status: ThreadStatus): Thread {
  return {
    id,
    branchId: 'b1',
    title,
    description: null,
    category: null,
    icon: null,
    status,
    injectionMode: 'auto',
    triggeredAtEntryId: null,
    resolvedAtEntryId: null,
    embeddingStale: 0,
    createdAt: 1,
    updatedAt: 1,
  }
}

function chapter(sequenceNumber: number, summary: string): StoreChapter {
  return {
    id: `chap_${sequenceNumber}`,
    branchId: 'b1',
    sequenceNumber,
    title: `Chapter ${sequenceNumber}`,
    summary,
    theme: 'loss',
    keywords: [],
    startEntryId: 'e_start',
    endEntryId: 'e_end',
    tokenCount: 1200,
    closedAt: 1,
    embeddingStale: 0,
    createdAt: 1,
    updatedAt: 1,
    hasCloseReport: false,
    closeReportActionId: null,
  }
}

const PROVIDER = {
  id: 'prov-1',
  type: 'openai-compatible' as const,
  displayName: 'Local',
  apiKey: 'k',
  endpoint: 'http://x/v1',
  favoriteModelIds: [] as string[],
}

function agentProfile(id: string, timeout: number | undefined) {
  return {
    id,
    kind: 'agent' as const,
    name: id,
    modelRef: { providerId: PROVIDER.id, modelId: 'm' },
    ...(timeout !== undefined ? { timeout } : {}),
  }
}

// Profile timeouts are seconds, as the call settings read them.
async function wireModels(timeouts: { lore?: number; classifier?: number } = {}): Promise<void> {
  const result = await hydrateAppSettings(async () => ({
    providers: [PROVIDER],
    profiles: [
      agentProfile('prof-lore', timeouts.lore),
      agentProfile('prof-classifier', timeouts.classifier),
    ],
    assignments: { 'lore-mgmt': 'prof-lore', classifier: 'prof-classifier' },
    defaultProviderId: PROVIDER.id,
    diagnostics: { enabled: false, debug_level_enabled: false },
  }))
  expect(result).toEqual({ status: 'ok' })
}

function openBranch(): void {
  currentStoryStore.set({
    storyId: 's1',
    branchId: 'b1',
    definition: DEFINITION,
    settings: STORY_SETTINGS_DEFAULTS,
  })
  entitiesStore.hydrate('b1', [])
  chaptersStore.hydrate('b1', [])
  threadsStore.hydrate('b1', [])
  hydrateEntries(phaseDb, 'b2', [OTHER_BRANCH])
  hydrateEntries(phaseDb, 'b1', ENTRIES)
}

function phaseCtx(abortSignal: AbortSignal = new AbortController().signal): PhaseContext {
  return phaseContextFor({
    actionId: 'act_close',
    abortSignal,
    db: phaseDb.db,
    runInTransaction: async () => undefined,
    storyId: 's1',
    branchId: 'b1',
  })
}

// What each run passes with its site.
const previousOf = (site: MetadataCallSite): Parameters<typeof readMetadataInputs>[2] =>
  site === REGEN_METADATA_SITE ? { before: 2 } : 'latest'

// As the phase does: the store inputs first, before the call's own range read.
async function drain(
  ctx: PhaseContext,
  range: CloseRange = RANGE,
  parts: readonly ChapterPartCut[] = ONE_PART,
  site: MetadataCallSite = CLOSE_METADATA_SITE,
) {
  const inputs = readMetadataInputs(ctx, site, previousOf(site))
  if ('status' in inputs) throw new Error(`readMetadataInputs refused: ${inputs.error.kind}`)
  const gen = requestChapterMetadata(ctx, range, parts, inputs, site)
  const events: PhaseEmittedEvent[] = []
  for (;;) {
    const next = await gen.next()
    if (next.done) return { events, outcome: next.value }
    events.push(next.value)
  }
}

let phaseDb: PhaseDb

beforeAll(async () => {
  phaseDb = await createPhaseDb()
})

beforeEach(async () => {
  generateStructuredMock.mockReset()
  vi.mocked(runProviderCall).mockReset()
  resetPhaseDb(phaseDb)
  resetAllStores()
  await wireModels()
  openBranch()
})

describe('readCloseRangeEntries', () => {
  it("reads the range's whole non-system rows, oldest first", async () => {
    const rows = await readCloseRangeEntries(phaseDb.db, 'b1', RANGE)
    expect(rows.map((e) => e.id)).toEqual(['e1', 'e2', 'e3', 'e5', 'e6'])
    // Whole rows: the trailing block is the builder's to strip.
    expect(rows[2]).toMatchObject({ id: 'e3', kind: 'ai_reply', content: ENTRIES[2]!.content })
  })

  it("starts at the range's start, past a closed chapter's rows", async () => {
    hydrateEntries(
      phaseDb,
      'b1',
      ENTRIES.map((e) => (e.position <= 3 ? { ...e, chapterId: 'chap_first' } : e)),
    )
    const rows = await readCloseRangeEntries(phaseDb.db, 'b1', { ...RANGE, startEntryId: 'e5' })
    expect(rows.map((e) => e.id)).toEqual(['e5', 'e6'])
  })

  // x2 is another branch's row: a fork copies rows with their ids, so an id alone is ambiguous.
  it('reads nothing for an end entry the branch does not have', async () => {
    expect(await readCloseRangeEntries(phaseDb.db, 'b1', { ...RANGE, endEntryId: 'x2' })).toEqual(
      [],
    )
  })

  it('reads nothing for a start entry the branch does not have', async () => {
    expect(await readCloseRangeEntries(phaseDb.db, 'b1', { ...RANGE, startEntryId: 'x2' })).toEqual(
      [],
    )
  })
})

describe('readMetadataInputs', () => {
  it("reads the latest chapter's summary, the branch's threads as held, the mode and lore-mgmt's config", () => {
    // Out of sequence order, as an open can hydrate them: its read has no ORDER BY, ids are random.
    chaptersStore.hydrate('b1', [
      chapter(1, 'Kael left the keep at dawn with the stolen sigil.'),
      chapter(3, 'Kael reached the marsh as the bells began to ring.'),
      chapter(2, 'Kael hid from the riders in a flooded chapel.'),
    ])
    const roster = [
      thread('thr_1', 'Find the heir', 'active'),
      thread('thr_3', 'The lost map', 'resolved'),
    ]
    threadsStore.hydrate('b1', roster)

    const inputs = readMetadataInputs(phaseCtx(), CLOSE_METADATA_SITE, 'latest')

    const settings = appSettingsStore.getAppSettings()
    expect(inputs).toEqual({
      previousChapterSummary: 'Kael reached the marsh as the bells began to ring.',
      threads: roster,
      mode: 'adventure',
      modelConfig: {
        providers: settings.providers,
        profiles: settings.profiles,
        assignments: settings.assignments,
        storyModels: {},
      },
      lead: null,
      narration: 'second',
      nameOf: expect.any(Function),
    })
    expect(settings.assignments).toMatchObject({ 'lore-mgmt': 'prof-lore' })
  })

  it("carries the story's model overrides into the config", () => {
    const models = { 'lore-mgmt': { providerId: 'prov-1', modelId: 'big' } }
    currentStoryStore.set({
      storyId: 's1',
      branchId: 'b1',
      definition: DEFINITION,
      settings: { ...STORY_SETTINGS_DEFAULTS, models },
    })

    expect(readMetadataInputs(phaseCtx(), CLOSE_METADATA_SITE, 'latest')).toMatchObject({
      modelConfig: { storyModels: models },
    })
  })

  it("reads no previous summary for a branch's first chapter", () => {
    expect(readMetadataInputs(phaseCtx(), CLOSE_METADATA_SITE, 'latest')).toMatchObject({
      previousChapterSummary: null,
    })
  })

  it('reads no summary or thread from stores loaded for another branch', () => {
    chaptersStore.hydrate('b2', [
      { ...chapter(1, 'On another branch the keep never fell.'), id: 'chap_b2', branchId: 'b2' },
    ])
    threadsStore.hydrate('b2', [
      { ...thread('thr_b2', 'Rebuild the keep', 'active'), branchId: 'b2' },
    ])

    const inputs = readMetadataInputs(phaseCtx(), CLOSE_METADATA_SITE, 'latest')

    expect(inputs).toHaveProperty('previousChapterSummary', null)
    expect(inputs).toHaveProperty('threads', [])
  })

  it.each([
    { name: 'no story is open', unload: () => currentStoryStore.clear() },
    { name: 'the stores hold another branch', unload: () => entitiesStore.hydrate('b2', []) },
  ])('fails when $name', ({ unload }) => {
    unload()
    expect(readMetadataInputs(phaseCtx(), CLOSE_METADATA_SITE, 'latest')).toEqual({
      status: 'failed',
      error: { kind: 'orchestrator', detail: 'chapter-close: branch not loaded' },
    })
  })

  // chapter-close.md → Regenerating a chapter summary: the chapter before the one regenerated. The
  // numbers are in the store's own order, which an open doesn't sort.
  it.each([
    {
      name: 'the one before it, past a later chapter',
      numbers: [1, 3, 2],
      before: 2,
      expected: 'The summary of chapter 1.',
    },
    {
      name: 'the highest of several below it',
      numbers: [1, 3, 2, 4],
      before: 4,
      expected: 'The summary of chapter 3.',
    },
    {
      name: 'the next one down across a gap',
      numbers: [3, 1],
      before: 3,
      expected: 'The summary of chapter 1.',
    },
    { name: 'none for the first chapter', numbers: [1, 2, 3], before: 1, expected: null },
  ])('asked for the chapter before a number, reads $name', ({ numbers, before, expected }) => {
    chaptersStore.hydrate(
      'b1',
      numbers.map((number) => chapter(number, `The summary of chapter ${number}.`)),
    )

    expect(readMetadataInputs(phaseCtx(), REGEN_METADATA_SITE, { before })).toMatchObject({
      previousChapterSummary: expected,
    })
  })

  it("opens a regeneration's branch refusal on its own kind", () => {
    currentStoryStore.clear()

    expect(readMetadataInputs(phaseCtx(), REGEN_METADATA_SITE, { before: 2 })).toEqual({
      status: 'failed',
      error: { kind: 'orchestrator', detail: 'chapter-summary-regen: branch not loaded' },
    })
  })
})

describe('requestChapterMetadata', () => {
  it('asks the lore-mgmt agent once, with no output bound of its own, and normalizes the reply', async () => {
    generateStructuredMock.mockResolvedValue({
      status: 'ok',
      value: {
        title: '  The Ford at Dusk ',
        summary: ` ${REPLY.summary}\n`,
        theme: ' loss ',
        keywords: ['Mora', 'mora', ' the ford ', '', 'the sigil'],
      },
      recoverable: [],
    })

    const { events, outcome } = await drain(phaseCtx())

    expect(outcome).toEqual({ status: 'ok', metadata: REPLY })
    expect(events).toEqual([])
    expect(generateStructuredMock).toHaveBeenCalledOnce()
    const [target, , schema, config, , options] = generateStructuredMock.mock.calls[0]!
    expect(target).toBe('lore-mgmt')
    expect(schema).toBe(chapterMetadataSchema)
    expect(config).toMatchObject({ assignments: { 'lore-mgmt': 'prof-lore' }, storyModels: {} })
    expect(options).toEqual({ actionId: 'act_close' })
  })

  it('prompts with the range, the latest chapter before it and the open threads', async () => {
    // Out of sequence order, as an open can hydrate them: its read has no ORDER BY, ids are random.
    chaptersStore.hydrate('b1', [
      chapter(1, 'Kael left the keep at dawn with the stolen sigil.'),
      chapter(3, 'Kael reached the marsh as the bells began to ring.'),
      chapter(2, 'Kael hid from the riders in a flooded chapel.'),
    ])
    threadsStore.hydrate('b1', [
      thread('thr_1', 'Find the heir', 'active'),
      thread('thr_2', 'The ford crossing', 'pending'),
      thread('thr_3', 'The lost map', 'resolved'),
      thread('thr_4', 'Warn the abbey', 'failed'),
    ])
    generateStructuredMock.mockResolvedValue({ status: 'ok', value: REPLY, recoverable: [] })

    await drain(phaseCtx())

    const { system, user } = generateStructuredMock.mock.calls[0]![1]
    expect(user).toContain('The marsh road ended at a wall of black water')
    expect(user).toContain('<user_turn>\nI wade in, holding the sigil above my head.\n</user_turn>')
    expect(user).toContain('Mora is waiting by the ford with a shuttered lantern.')
    expect(user).not.toContain('She laughs, not kindly')
    expect(user).not.toContain('The classifier could not read this turn.')
    expect(user).not.toContain('<state>')
    expect(user).not.toContain('nobody crossed the marsh')
    expect(user).toContain(
      '# The previous chapter\nKael reached the marsh as the bells began to ring.',
    )
    expect(user).not.toContain('Kael left the keep at dawn')
    expect(user).not.toContain('flooded chapel')
    expect(user).toContain('- Find the heir (active)\n- The ford crossing (pending)')
    expect(user).not.toContain('The lost map')
    expect(user).not.toContain('Warn the abbey')
    expect(system).not.toContain('Mora')
    expect(system).not.toContain('Find the heir')
    // The open story's mode reaches the prompt: DEFINITION is an adventure.
    expect(system).toContain('Each is what the lead does, says or attempts')
  })

  // An open publishes its branch over the working-set stores (loadAndPublish).
  it('prompts with the inputs read before it, though another branch is published during its range read', async () => {
    chaptersStore.hydrate('b1', [chapter(1, 'Kael left the keep at dawn with the stolen sigil.')])
    threadsStore.hydrate('b1', [thread('thr_1', 'Find the heir', 'active')])
    generateStructuredMock.mockResolvedValue({ status: 'ok', value: REPLY, recoverable: [] })

    const call = drain(phaseCtx())
    entitiesStore.hydrate('b2', [])
    chaptersStore.hydrate('b2', [
      { ...chapter(1, 'On another branch the keep never fell.'), id: 'chap_b2', branchId: 'b2' },
    ])
    threadsStore.hydrate('b2', [
      { ...thread('thr_b2', 'Rebuild the keep', 'active'), branchId: 'b2' },
    ])
    currentStoryStore.set({
      storyId: 's2',
      branchId: 'b2',
      definition: DEFINITION,
      settings: STORY_SETTINGS_DEFAULTS,
    })
    const { outcome } = await call

    // Past the branch check: the publish landed after it, during the read.
    expect(outcome).toMatchObject({ status: 'ok' })
    const { user } = generateStructuredMock.mock.calls[0]![1]
    expect(user).toContain(
      '# The previous chapter\nKael left the keep at dawn with the stolen sigil.',
    )
    expect(user).toContain('# Open threads\n- Find the heir (active)')
  })

  it('yields a recoverable_error per retried attempt before its outcome', async () => {
    generateStructuredMock.mockResolvedValue({
      status: 'ok',
      value: REPLY,
      recoverable: [
        { tier: 'provider', reason: 'timeout', detail: 'lore-mgmt: timeout after 30000ms' },
        { tier: 'parse', detail: 'reply was not JSON', attempt: 1 },
      ],
    })

    const { events, outcome } = await drain(phaseCtx())

    expect(events).toEqual([
      {
        type: 'recoverable_error',
        error: { kind: 'provider', reason: 'timeout', detail: 'lore-mgmt: timeout after 30000ms' },
      },
      { type: 'recoverable_error', error: { kind: 'phase-logic', detail: 'reply was not JSON' } },
    ])
    expect(outcome).toMatchObject({ status: 'ok' })
  })

  it.each([
    {
      name: 'a provider failure',
      error: { tier: 'provider', reason: 'network', detail: 'ECONNREFUSED' },
      expected: { kind: 'provider', reason: 'network', detail: 'ECONNREFUSED' },
    },
    {
      name: 'a parse failure after its retries',
      error: { tier: 'parse', detail: SCHEMA_MISS, attempt: 3 },
      expected: { kind: 'phase-logic', detail: SCHEMA_MISS },
    },
    {
      name: 'a window refusal',
      error: {
        tier: 'context-window',
        detectedBy: 'check',
        estimate: 41_000,
        providerId: 'prov-1',
        modelId: 'm',
        window: 32_768,
        windowSource: 'configured',
      },
      expected: {
        kind: 'context-window',
        target: 'lore-mgmt',
        detectedBy: 'check',
        estimate: 41_000,
        providerId: 'prov-1',
        modelId: 'm',
        window: 32_768,
        windowSource: 'configured',
      },
    },
    {
      name: 'a reply cut off short of a whole document',
      error: {
        tier: 'reply-cut-off',
        cause: 'max-output',
        outputTokens: 512,
        reasoningTokens: null,
        maxOutput: 512,
        window: null,
        providerId: 'prov-1',
        modelId: 'm',
        fromOverride: false,
      },
      expected: {
        kind: 'reply-cut-off',
        target: 'lore-mgmt',
        cause: 'max-output',
        outputTokens: 512,
        reasoningTokens: null,
        maxOutput: 512,
        window: null,
        providerId: 'prov-1',
        modelId: 'm',
        fromOverride: false,
      },
    },
  ] satisfies { name: string; error: CallRetryError; expected: PipelineError }[])(
    'fails on $name',
    async ({ error, expected }) => {
      generateStructuredMock.mockResolvedValue({ status: 'failed', error, recoverable: [] })
      const { outcome } = await drain(phaseCtx())
      expect(outcome).toEqual({ status: 'failed', error: expected })
    },
  )

  it("fails as a config fault when the lore-mgmt model doesn't resolve", async () => {
    generateStructuredMock.mockResolvedValue({
      status: 'not-configured',
      kind: 'no-profile-assigned',
    })
    const { outcome } = await drain(phaseCtx())
    expect(outcome).toEqual({
      status: 'failed',
      error: {
        kind: 'config-resolver',
        failure: 'no-profile-assigned',
        target: 'lore-mgmt',
        phaseName: 'metadata',
      },
    })
  })

  it('returns aborted on a cancel, after the events of the attempts it retried', async () => {
    const controller = new AbortController()
    generateStructuredMock.mockImplementation(
      (...args: unknown[]) =>
        new Promise((resolve) => {
          const signal = args[4] as AbortSignal
          const settle = () =>
            resolve({
              status: 'aborted',
              recoverable: [{ tier: 'provider', reason: 'network', detail: 'fetch failed' }],
            })
          if (signal.aborted) settle()
          else signal.addEventListener('abort', settle)
        }) as never,
    )

    const call = drain(phaseCtx(controller.signal))
    controller.abort()
    const { events, outcome } = await call

    expect(outcome).toEqual({ status: 'aborted' })
    expect(events).toEqual([
      {
        type: 'recoverable_error',
        error: { kind: 'provider', reason: 'network', detail: 'fetch failed' },
      },
    ])
  })

  // chapter-close.md → When a task stops: each attempt holds lore-mgmt's bound; a timeout retries.
  describe('the per-attempt bound on the call', () => {
    async function runOnFakeClock() {
      vi.useFakeTimers()
      try {
        const call = drain(phaseCtx())
        // Past two 300 s attempts and the backoff between them.
        await vi.advanceTimersByTimeAsync(1_000_000)
        return await call
      } finally {
        vi.useRealTimers()
      }
    }

    it("fails after its second attempt at the lore-mgmt profile's timeout, not the classifier's", async () => {
      await wireModels({ lore: 45, classifier: 30 })
      generateStructuredMock.mockImplementation(realGenerateStructured)
      const waited = stallEachAttempt()

      const { events, outcome } = await runOnFakeClock()

      const timeout = timedOut('lore-mgmt: timeout after 45000ms')
      expect(waited).toEqual([45_000, 45_000])
      expect(events).toEqual([{ type: 'recoverable_error', error: timeout }])
      expect(outcome).toEqual({ status: 'failed', error: timeout })
    })

    it("leaves no timer once the call settles, its attempt's bound disarmed", async () => {
      generateStructuredMock.mockImplementation(realGenerateStructured)
      vi.mocked(runProviderCall).mockResolvedValue(providerReply(REPLY))
      vi.useFakeTimers()
      try {
        const { outcome } = await drain(phaseCtx())
        expect(outcome).toMatchObject({ status: 'ok' })
        expect(runProviderCall).toHaveBeenCalledOnce()
        expect(vi.getTimerCount()).toBe(0)
      } finally {
        vi.useRealTimers()
      }
    })

    it('bounds each attempt at 300000 ms when the lore-mgmt profile sets no timeout', async () => {
      await wireModels({ classifier: 30 })
      generateStructuredMock.mockImplementation(realGenerateStructured)
      const waited = stallEachAttempt()

      const { outcome } = await runOnFakeClock()

      expect(waited).toEqual([300_000, 300_000])
      expect(outcome).toEqual({
        status: 'failed',
        error: timedOut('lore-mgmt: timeout after 300000ms'),
      })
    })
  })
})

describe('requestChapterMetadata over parts', () => {
  it("makes one call and no merge for a chapter of one part, opening on the call's marker", async () => {
    generateStructuredMock.mockResolvedValue({ status: 'ok', value: REPLY, recoverable: [] })

    const { outcome } = await drain(phaseCtx(), RANGE, ONE_PART)

    expect(outcome).toEqual({ status: 'ok', metadata: REPLY })
    expect(callKinds()).toEqual(['chapter'])
    const { user } = generateStructuredMock.mock.calls[0]![1]
    expect(user.startsWith('Give this chapter its title, summary, theme and keywords.\n\n')).toBe(
      true,
    )
  })

  it("asks once per part, in order, then merges, and returns the merge's metadata, normalized", async () => {
    answerParts()

    const { events, outcome } = await drain(phaseCtx(), RANGE, THREE_PARTS)

    expect(outcome).toEqual({ status: 'ok', metadata: MERGED })
    expect(events).toEqual([])
    expect(callKinds()).toEqual(['part', 'part', 'part', 'chapter'])
    for (const [target, , , config, , options] of generateStructuredMock.mock.calls) {
      expect(target).toBe('lore-mgmt')
      expect(config).toMatchObject({ assignments: { 'lore-mgmt': 'prof-lore' } })
      expect(options).toEqual({ actionId: 'act_close' })
    }
  })

  it("prompts each part with its own entries and the chapter's other inputs", async () => {
    chaptersStore.hydrate('b1', [chapter(1, 'Kael left the keep at dawn with the stolen sigil.')])
    threadsStore.hydrate('b1', [
      thread('thr_1', 'Find the heir', 'active'),
      thread('thr_3', 'The lost map', 'resolved'),
    ])
    answerParts()

    await drain(phaseCtx(), RANGE, THREE_PARTS)

    const [first, second, third] = generateStructuredMock.mock.calls.map(([, prompt]) => prompt)
    expect(first!.user.startsWith('Summarize this part of the chapter.\n\n')).toBe(true)
    expect(first!.user).toContain('The marsh road ended at a wall of black water')
    expect(first!.user).toContain(
      '<user_turn>\nI wade in, holding the sigil above my head.\n</user_turn>',
    )
    expect(first!.user).not.toContain('The cold takes your breath')
    expect(second!.user).toContain('The cold takes your breath')
    expect(second!.user).not.toContain('I wade in')
    expect(second!.user).not.toContain('Mora is waiting')
    expect(third!.user).toContain('I climb out on the far bank')
    expect(third!.user).toContain('Mora is waiting by the ford')
    expect(third!.user).not.toContain('The cold takes your breath')
    expect(third!.user).not.toContain('She laughs, not kindly')
    for (const prompt of [first!, second!, third!]) {
      expect(prompt.user).toContain(
        '# The previous chapter\nKael left the keep at dawn with the stolen sigil.',
      )
      expect(prompt.user).toContain('# Open threads\n- Find the heir (active)')
      expect(prompt.user).not.toContain('The lost map')
      expect(prompt.user).not.toContain('<state>')
      // DEFINITION is an adventure.
      expect(prompt.system).toContain('Each is what the lead does, says or attempts')
      expect(prompt.system).not.toContain('Find the heir')
    }
  })

  it('prompts the merge with the part summaries in order, the prior summary and the open threads', async () => {
    chaptersStore.hydrate('b1', [chapter(1, 'Kael left the keep at dawn with the stolen sigil.')])
    threadsStore.hydrate('b1', [thread('thr_1', 'Find the heir', 'active')])
    answerParts()

    await drain(phaseCtx(), RANGE, THREE_PARTS)

    const merge = generateStructuredMock.mock.calls[3]![1]
    expect(
      merge.user.startsWith(
        'Give the chapter its title, summary, theme and keywords from the summaries of its parts.\n\n',
      ),
    ).toBe(true)
    expect(merge.user).toContain(
      `# The chapter's parts\n\n## Part 1\n${PART_SUMMARIES[0]}\n\n## Part 2\n${PART_SUMMARIES[1]}\n\n## Part 3\n${PART_SUMMARIES[2]}`,
    )
    expect(merge.user).toContain(
      '# The previous chapter\nKael left the keep at dawn with the stolen sigil.',
    )
    expect(merge.user).toContain('# Open threads\n- Find the heir (active)')
    expect(merge.user).not.toContain('The marsh road ended')
    expect(merge.system).not.toContain(PART_SUMMARIES[0])
  })

  it('fails at a failed part call, making no further call', async () => {
    answerParts({ failPart: 2 })

    const { outcome } = await drain(phaseCtx(), RANGE, THREE_PARTS)

    expect(outcome).toEqual({
      status: 'failed',
      error: { kind: 'provider', reason: 'network', detail: 'ECONNRESET' },
    })
    expect(callKinds()).toEqual(['part', 'part'])
  })

  it('fails at a failed merge', async () => {
    answerParts({ failMerge: true })

    const { outcome } = await drain(phaseCtx(), RANGE, THREE_PARTS)

    expect(outcome).toEqual({
      status: 'failed',
      error: { kind: 'phase-logic', detail: SCHEMA_MISS },
    })
    expect(callKinds()).toEqual(['part', 'part', 'part', 'chapter'])
  })

  it.each([
    { name: 'between part calls', at: 1, calls: ['part'] },
    { name: 'after the last part, before the merge', at: 3, calls: ['part', 'part', 'part'] },
  ])('returns aborted on a cancel $name, making no further call', async ({ at, calls }) => {
    const controller = new AbortController()
    answerParts({
      onPart: (part) => {
        if (part === at) controller.abort()
      },
    })

    const { outcome } = await drain(phaseCtx(controller.signal), RANGE, THREE_PARTS)

    expect(outcome).toEqual({ status: 'aborted' })
    expect(callKinds()).toEqual(calls)
  })

  it.each([
    { name: 'a part call', at: 2, calls: ['part', 'part'] },
    { name: 'the merge', at: 4, calls: ['part', 'part', 'part', 'chapter'] },
  ])('returns aborted on a cancel during $name, making no further call', async ({ at, calls }) => {
    const controller = new AbortController()
    let call = 0
    generateStructuredMock.mockImplementation(
      (_target, _prompt, schema, _config, signal) =>
        new Promise((resolve) => {
          if (++call === at) {
            signal.addEventListener('abort', () => resolve({ status: 'aborted', recoverable: [] }))
            controller.abort()
            return
          }
          const value = schema === chapterPartSummarySchema ? { summary: 'A part.' } : MERGED
          resolve({ status: 'ok', value, recoverable: [] })
        }) as never,
    )

    const { outcome } = await drain(phaseCtx(controller.signal), RANGE, THREE_PARTS)

    expect(outcome).toEqual({ status: 'aborted' })
    expect(callKinds()).toEqual(calls)
  })

  it("yields each call's retried attempts, in call order", async () => {
    let part = 0
    generateStructuredMock.mockImplementation(async (_target, _prompt, schema) => {
      if (schema === chapterPartSummarySchema) {
        part++
        return {
          status: 'ok',
          value: { summary: PART_SUMMARIES[part - 1] },
          recoverable: [{ tier: 'provider', reason: 'timeout', detail: `part ${part}` }],
        } as never
      }
      return {
        status: 'ok',
        value: MERGED,
        recoverable: [{ tier: 'parse', detail: 'the merge reply was not JSON', attempt: 1 }],
      } as never
    })

    const { events } = await drain(phaseCtx(), RANGE, THREE_PARTS)

    expect(events).toEqual([
      {
        type: 'recoverable_error',
        error: { kind: 'provider', reason: 'timeout', detail: 'part 1' },
      },
      {
        type: 'recoverable_error',
        error: { kind: 'provider', reason: 'timeout', detail: 'part 2' },
      },
      {
        type: 'recoverable_error',
        error: { kind: 'provider', reason: 'timeout', detail: 'part 3' },
      },
      {
        type: 'recoverable_error',
        error: { kind: 'phase-logic', detail: 'the merge reply was not JSON' },
      },
    ])
  })

  // Four calls of one 30 s attempt each take 120 s: a bound shared across them would expire in the
  // second.
  it("bounds each call's attempts on their own, so calls that each fit the bound all land", async () => {
    await wireModels({ lore: 45 })
    generateStructuredMock.mockImplementation(realGenerateStructured)
    const replies: unknown[] = [
      { summary: 'A part.' },
      { summary: 'A part.' },
      { summary: 'A part.' },
      MERGED,
    ]
    vi.mocked(runProviderCall).mockImplementation(
      ({ abortSignal }) =>
        new Promise<never>((resolve, reject) => {
          const timer = setTimeout(() => resolve(providerReply(replies.shift())), 30_000)
          abortSignal?.addEventListener(
            'abort',
            () => {
              clearTimeout(timer)
              reject(new DOMException('aborted', 'AbortError'))
            },
            { once: true },
          )
        }),
    )
    vi.useFakeTimers()
    try {
      const call = drain(phaseCtx(), RANGE, THREE_PARTS)
      await vi.advanceTimersByTimeAsync(200_000)
      const { events, outcome } = await call

      expect(outcome).toEqual({ status: 'ok', metadata: MERGED })
      expect(events).toEqual([])
      expect(callKinds()).toEqual(['part', 'part', 'part', 'chapter'])
      expect(runProviderCall).toHaveBeenCalledTimes(4)
    } finally {
      vi.useRealTimers()
    }
  })

  it('fails, not aborts, when a later part call times out on both its attempts', async () => {
    await wireModels({ lore: 45 })
    generateStructuredMock.mockImplementation(realGenerateStructured)
    const waited = stallEachAttempt()
    vi.mocked(runProviderCall).mockResolvedValueOnce(providerReply({ summary: 'A part.' }))
    vi.useFakeTimers()
    try {
      const call = drain(phaseCtx(), RANGE, THREE_PARTS)
      await vi.advanceTimersByTimeAsync(1_000_000)
      const { events, outcome } = await call

      const timeout = timedOut('lore-mgmt: timeout after 45000ms')
      expect(waited).toEqual([45_000, 45_000])
      expect(events).toEqual([{ type: 'recoverable_error', error: timeout }])
      expect(outcome).toEqual({ status: 'failed', error: timeout })
      expect(callKinds()).toEqual(['part', 'part'])
      expect(runProviderCall).toHaveBeenCalledTimes(3)
    } finally {
      vi.useRealTimers()
    }
  })
})

describe('requestChapterMetadata under a site', () => {
  // The yields and the calls in one log, so a progress yielded after its call reads out of order.
  async function timelineOf(
    site: MetadataCallSite,
    parts: readonly ChapterPartCut[],
    abortAtCall?: number,
  ) {
    const controller = new AbortController()
    const timeline: unknown[] = []
    let calls = 0
    generateStructuredMock.mockImplementation(async (_target, _prompt, schema) => {
      const isPart = schema === chapterPartSummarySchema
      timeline.push(isPart ? 'part call' : 'chapter call')
      if (++calls === abortAtCall) controller.abort()
      const value = isPart ? { summary: 'A part.' } : MERGED
      return { status: 'ok', value, recoverable: [] } as never
    })
    const ctx = phaseCtx(controller.signal)
    const inputs = readMetadataInputs(ctx, site, previousOf(site))
    if ('status' in inputs) throw new Error(`readMetadataInputs refused: ${inputs.error.kind}`)
    const gen = requestChapterMetadata(ctx, RANGE, parts, inputs, site)
    for (;;) {
      const next = await gen.next()
      if (next.done) return { timeline, outcome: next.value }
      timeline.push(next.value)
    }
  }

  const partOf3 = (part: number) => ({ type: 'metadata_progress', part, total: 3, stage: 'part' })
  const MERGING = { type: 'metadata_progress', part: 3, total: 3, stage: 'merge' }

  it('with progress, yields each part and then the merge, each before its call', async () => {
    const { timeline, outcome } = await timelineOf(REGEN_METADATA_SITE, THREE_PARTS)

    expect(outcome).toEqual({ status: 'ok', metadata: MERGED })
    expect(timeline).toEqual([
      partOf3(1),
      'part call',
      partOf3(2),
      'part call',
      partOf3(3),
      'part call',
      MERGING,
      'chapter call',
    ])
  })

  it("yields no progress under the close's site", async () => {
    const { timeline } = await timelineOf(CLOSE_METADATA_SITE, THREE_PARTS)

    expect(timeline).toEqual(['part call', 'part call', 'part call', 'chapter call'])
  })

  it('yields no progress for a chapter of one part', async () => {
    const { timeline } = await timelineOf(REGEN_METADATA_SITE, ONE_PART)

    expect(timeline).toEqual(['chapter call'])
  })

  it.each([
    { name: 'the next part', at: 1, expected: [partOf3(1), 'part call'] },
    {
      name: 'the merge',
      at: 3,
      expected: [partOf3(1), 'part call', partOf3(2), 'part call', partOf3(3), 'part call'],
    },
  ])('polls the cancel before it yields $name', async ({ at, expected }) => {
    const { timeline, outcome } = await timelineOf(REGEN_METADATA_SITE, THREE_PARTS, at)

    expect(outcome).toEqual({ status: 'aborted' })
    expect(timeline).toEqual(expected)
  })

  it.each([
    { name: 'the one call', parts: ONE_PART, at: 1 },
    { name: "a part's call", parts: THREE_PARTS, at: 2 },
    { name: 'the merge', parts: THREE_PARTS, at: 4 },
  ])("names the site's phase when $name finds no model", async ({ parts, at }) => {
    let calls = 0
    generateStructuredMock.mockImplementation(async (_target, _prompt, schema) => {
      if (++calls === at) return { status: 'not-configured', kind: 'no-profile-assigned' } as never
      const value = schema === chapterPartSummarySchema ? { summary: 'A part.' } : MERGED
      return { status: 'ok', value, recoverable: [] } as never
    })

    const { outcome } = await drain(phaseCtx(), RANGE, parts, REGEN_METADATA_SITE)

    expect(outcome).toEqual({
      status: 'failed',
      error: {
        kind: 'config-resolver',
        failure: 'no-profile-assigned',
        target: 'lore-mgmt',
        phaseName: 'chapter-metadata',
      },
    })
    expect(generateStructuredMock).toHaveBeenCalledTimes(at)
  })
})

// memory/chapter-close.md → Phase 2: the lead by name and the narration, with a mark where the
// lead changed; read with the call's other store inputs, while the branch check holds.
describe('the lead, the narration and the marks', () => {
  const AEFRE = 'char_aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'
  const BAEL = 'char_bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb'
  const WARDENS = 'fact_cccccccc-cccc-cccc-cccc-cccccccccccc'
  const GONE = 'char_99999999-9999-9999-9999-999999999999'
  const LEAD_LINE =
    'The story\'s lead is Bael. Outside quoted speech, "I" and "you" in the turns are the lead'
  const CLAUSE = ', except where a turn names another'

  const entityRow = (
    id: string,
    kind: Entity['kind'],
    name: string,
    isLead: 0 | 1,
    branchId = 'b1',
  ) =>
    ({
      id,
      branchId,
      kind,
      name,
      status: 'active',
      description: null,
      keywords: [],
      isLead,
    }) as unknown as Entity

  // e1 to e3 were written under Aefre, e5 on under Bael, the lead now; s4 is a system row.
  const STAMPED = ENTRIES.map(
    (e): StoryEntry =>
      e.kind === 'system'
        ? e
        : {
            ...e,
            metadata: {
              sceneEntities: [],
              currentLocationId: null,
              worldTime: e.position,
              leadId: e.position <= 3 ? AEFRE : BAEL,
            },
          },
  )

  const readInputs = () => {
    const inputs = readMetadataInputs(phaseCtx(), CLOSE_METADATA_SITE, 'latest')
    if ('status' in inputs) throw new Error(`readMetadataInputs refused: ${inputs.error.kind}`)
    return inputs
  }

  afterEach(() => {
    vi.restoreAllMocks()
  })

  it("reads the flagged lead, the narration and each of the branch's characters by name", () => {
    entitiesStore.hydrate('b1', [
      entityRow(AEFRE, 'character', 'Aefre\n  the Elder', 0),
      entityRow(BAEL, 'character', 'Bael\n  the Bold', 1),
      entityRow(WARDENS, 'faction', 'The Wardens', 0),
    ])

    const inputs = readInputs()

    expect(inputs.lead).toEqual({ id: BAEL, name: 'Bael the Bold' })
    expect(inputs.narration).toBe('second')
    expect(inputs.nameOf(AEFRE)).toBe('Aefre the Elder')
    expect(inputs.nameOf(BAEL)).toBe('Bael the Bold')
    expect(inputs.nameOf(WARDENS)).toBeUndefined()
    expect(inputs.nameOf(GONE)).toBeUndefined()
  })

  it('reads two flagged rows as no lead, and logs the double from its site', () => {
    const error = vi.spyOn(logger, 'error').mockImplementation(() => {})
    entitiesStore.hydrate('b1', [
      entityRow(AEFRE, 'character', 'Aefre', 1),
      entityRow(BAEL, 'character', 'Bael', 1),
    ])

    expect(readInputs().lead).toBeNull()
    expect(error).toHaveBeenCalledWith('pipeline.lead_double', {
      site: 'chapter-close-metadata',
      branchId: 'b1',
      ids: [AEFRE, BAEL],
    })
  })

  it("logs a regeneration's double lead from its own site", () => {
    const error = vi.spyOn(logger, 'error').mockImplementation(() => {})
    entitiesStore.hydrate('b1', [
      entityRow(AEFRE, 'character', 'Aefre', 1),
      entityRow(BAEL, 'character', 'Bael', 1),
    ])

    expect(readMetadataInputs(phaseCtx(), REGEN_METADATA_SITE, { before: 2 })).toHaveProperty(
      'lead',
      null,
    )
    expect(error).toHaveBeenCalledWith('pipeline.lead_double', {
      site: 'chapter-summary-regen',
      branchId: 'b1',
      ids: [AEFRE, BAEL],
    })
  })

  // An open publishes its branch over the working-set stores; the names must be the ones read.
  it('answers names from the read, though another branch is published after it', () => {
    entitiesStore.hydrate('b1', [
      entityRow(AEFRE, 'character', 'Aefre', 0),
      entityRow(BAEL, 'character', 'Bael', 1),
    ])
    const inputs = readInputs()

    entitiesStore.hydrate('b2', [entityRow(AEFRE, 'character', 'Someone else', 0, 'b2')])

    expect(inputs.nameOf(AEFRE)).toBe('Aefre')
    expect(inputs.lead).toEqual({ id: BAEL, name: 'Bael' })
  })

  it('prompts a chapter of one part with the narration, the lead and a mark on each run', async () => {
    entitiesStore.hydrate('b1', [
      entityRow(AEFRE, 'character', 'Aefre', 0),
      entityRow(BAEL, 'character', 'Bael', 1),
    ])
    hydrateEntries(phaseDb, 'b1', STAMPED)
    generateStructuredMock.mockResolvedValue({ status: 'ok', value: REPLY, recoverable: [] })

    await drain(phaseCtx())

    const { system, user } = generateStructuredMock.mock.calls[0]![1]
    expect(user).toContain(
      `# The narration\nThe chapter is narrated in the second person.\n${LEAD_LINE}${CLAUSE}.\n\n# The chapter\n`,
    )
    expect(user).toMatch(/Aefre[^\n]*\n+The marsh road ended/)
    expect(user).toMatch(/Bael[^\n]*\n+<user_turn>\nI climb out on the far bank/)
    expect(user).not.toContain('char_')
    expect(system).not.toContain('Aefre')
    expect(system).not.toContain('Bael')
  })

  // THREE_PARTS: e1–e2 (Aefre), e3 (Aefre), e5–e6 (Bael).
  it('walks each part on its own, and gives the merge no lead and no narration', async () => {
    entitiesStore.hydrate('b1', [
      entityRow(AEFRE, 'character', 'Aefre', 0),
      entityRow(BAEL, 'character', 'Bael', 1),
    ])
    hydrateEntries(phaseDb, 'b1', STAMPED)
    answerParts()

    await drain(phaseCtx(), RANGE, THREE_PARTS)

    const [first, second, third, merge] = generateStructuredMock.mock.calls.map(
      ([, prompt]) => prompt,
    )
    expect(first!.user).toMatch(/Aefre[^\n]*\n+The marsh road ended/)
    expect(first!.user).toContain(`${LEAD_LINE}${CLAUSE}.`)
    // The part before it ended under Aefre; this part's walk starts again from Bael.
    expect(second!.user).toMatch(/Aefre[^\n]*\n+The cold takes your breath at once\./)
    expect(second!.user).toContain(`${LEAD_LINE}${CLAUSE}.`)
    expect(third!.user).toContain(`${LEAD_LINE}.\n\n# This part of the chapter\n`)
    expect(third!.user).not.toContain('Aefre')
    expect(third!.user).not.toContain(CLAUSE)
    expect(merge!.user).not.toContain('# The narration')
    expect(merge!.user).not.toContain("The story's lead")
  })
})
