import type { DatabaseSync } from 'node:sqlite'

import { DrizzleQueryError } from 'drizzle-orm'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

import {
  APP_SETTINGS_DEFAULTS,
  STORY_SETTINGS_DEFAULTS,
  storyEntries,
  type CaptureFailureStage,
  type DbCtx,
  type Entity,
  type EntryMetadata,
  type ProbeCapturePayload,
  type ProviderInstance,
  type Story,
  type StoryDefinition,
  type StoryEntry,
  type StorySettings,
} from '@/lib/db'
import { createTestDb } from '@/lib/db/__tests__/test-db'
import {
  __resetDiagnosticsGate,
  __resetHttpCallKnownSecrets,
  configureDiagnosticsGate,
  registerProviderSecrets,
  type Logger,
} from '@/lib/diagnostics'
import { spyLogger } from '@/lib/diagnostics/__tests__/spy-logger'
import {
  EmbedderInitError,
  listInstalledLocal,
  type EmbedderConfigResolution,
} from '@/lib/embedder'
import { installedModel } from '@/lib/embedder/__tests__/installed-fixtures'
import type {
  composeRetrievalEmbedDeps,
  resolveStorySwapConfigLive,
  storyVectorDims,
} from '@/lib/embedder-swap'
import { __resetCaptureMode, armDeepCapture, decompressPayload, peekCaptureMode } from '@/lib/probe'
import {
  buildStructuralFloor,
  countTokens,
  RANKER_DEFAULTS,
  RetrievalFaultError,
  type Candidate,
  type CandidateTrace,
  type InjectedAwareness,
  type KeywordInjection,
  type QueryStack,
  type RankedType,
  type RetrievalOutcome,
  type RetrievalParams,
  type RetrievalPartial,
  type RetrievalSuccess,
  type RetrievalTimings,
  type RetrievalType,
  type buildScanText,
  type readPromptBuffer,
  type readScanEntries,
  type runRetrieval,
} from '@/lib/retrieval'
import {
  retrievalFailure,
  retrievalPartial,
  retrievalSuccess,
} from '@/lib/retrieval/__tests__/outcome'
import {
  appSettingsStore,
  chaptersStore,
  currentStoryStore,
  entitiesStore,
  hydrateAppSettings,
  resetAllStores,
  storiesStore,
  type StoreChapter,
} from '@/lib/stores'
import { emptyEntityView } from '@/lib/world'

import { createPhaseDb, hydrateEntries, resetPhaseDb, type PhaseDb } from './__tests__/phase-db'
import { RETRIEVAL_INTERMEDIATE_KEY } from './intermediates'
import { ensurePerTurnPipelineRegistered, PER_TURN_KIND } from './per-turn'
import { RETRIEVAL_PHASE_NAME } from './per-turn-retrieval'
import {
  __resetRunTimeEmbeddingProbe,
  configureRunTimeEmbeddingProbe,
  type RunTimeEmbeddingProbe,
} from './run-time-embedding-probe'
import { phaseContextFor } from '../__tests__/phase-context'
import { getPipeline } from '../authoring/registry'
import type { PhaseEmittedEvent, PhaseResult } from '../types'

// Typed rather than a bare `vi.fn()` so a mocked resolution missing `partial`
// fails to compile instead of silently feeding the phase `undefined`.
const {
  runRetrievalMock,
  refreshEmbeddingStatusMock,
  composeRetrievalEmbedDepsMock,
  storyVectorDimsMock,
  resolveStorySwapConfigLiveMock,
  readPromptBufferMock,
  readScanEntriesMock,
  buildScanTextMock,
  countTokensMock,
  tokenizer,
  real,
} = vi.hoisted(() => ({
  runRetrievalMock: vi.fn<typeof runRetrieval>(),
  refreshEmbeddingStatusMock: vi.fn(),
  composeRetrievalEmbedDepsMock: vi.fn<typeof composeRetrievalEmbedDeps>(),
  storyVectorDimsMock: vi.fn<(storyId: string, modelId: string) => Promise<number[]>>(),
  resolveStorySwapConfigLiveMock: vi.fn<typeof resolveStorySwapConfigLive>(),
  readPromptBufferMock: vi.fn<typeof readPromptBuffer>(),
  readScanEntriesMock: vi.fn<typeof readScanEntries>(),
  buildScanTextMock: vi.fn<typeof buildScanText>(),
  countTokensMock: vi.fn<typeof countTokens>(),
  tokenizer: { failsOn: null as string | null },
  // Filled by the module mocks below, for beforeEach to put back.
  real: {} as {
    composeRetrievalEmbedDeps: typeof composeRetrievalEmbedDeps
    resolveStorySwapConfigLive: typeof resolveStorySwapConfigLive
    storyVectorDims: typeof storyVectorDims
    readPromptBuffer: typeof readPromptBuffer
    readScanEntries: typeof readScanEntries
    buildScanText: typeof buildScanText
    countTokens: typeof countTokens
  },
}))

vi.mock('@/lib/retrieval', async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>()
  // The real functions, watched: a case makes one reject, stall or throw.
  real.readPromptBuffer = actual.readPromptBuffer as typeof readPromptBuffer
  real.readScanEntries = actual.readScanEntries as typeof readScanEntries
  real.buildScanText = actual.buildScanText as typeof buildScanText
  const count = actual.countTokens as typeof countTokens
  real.countTokens = (text) => {
    if (text === tokenizer.failsOn) throw new Error('tokenizer gone')
    return count(text)
  }
  return {
    ...actual,
    countTokens: countTokensMock,
    runRetrieval: runRetrievalMock,
    readPromptBuffer: readPromptBufferMock,
    readScanEntries: readScanEntriesMock,
    buildScanText: buildScanTextMock,
  }
})

vi.mock('@/lib/embedder-swap', async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>()
  // The real composition, watched: which action id the phase hands it is under test.
  real.composeRetrievalEmbedDeps =
    actual.composeRetrievalEmbedDeps as typeof composeRetrievalEmbedDeps
  real.resolveStorySwapConfigLive =
    actual.resolveStorySwapConfigLive as typeof resolveStorySwapConfigLive
  real.storyVectorDims = actual.storyVectorDims as typeof storyVectorDims
  return {
    ...actual,
    refreshEmbeddingStatus: refreshEmbeddingStatusMock,
    composeRetrievalEmbedDeps: composeRetrievalEmbedDepsMock,
    // No bridge to list vec tables through: each case says where the story's vectors are.
    storyVectorDims: storyVectorDimsMock,
    resolveStorySwapConfigLive: resolveStorySwapConfigLiveMock,
  }
})

// The phase resolves the story's embedder live; no bridge exists here to list through.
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

const definition = {
  mode: 'adventure' as const,
  narration: 'first' as const,
  genre: { label: 'Fantasy', promptBody: 'High fantasy.' },
  tone: { label: 'Wry', promptBody: 'Dry humor.' },
  setting: 'A keep on a hill.',
  calendarSystemId: 'gregorian',
  worldTimeOrigin: { year: 0 },
}

const UNPROBED_PROVIDER: ProviderInstance = {
  id: 'prov-1',
  type: 'openai-compatible',
  displayName: 'Local',
  apiKey: 'k',
  endpoint: 'http://localhost:1234/v1',
  favoriteModelIds: [],
}

/** A provider-backed story whose model has no cached dimension. */
async function seedUnprobedProviderStory(): Promise<void> {
  await hydrateAppSettings(async () => ({
    ...APP_SETTINGS_DEFAULTS,
    providers: [UNPROBED_PROVIDER],
  }))
  seedOpenStory({
    settings: {
      embeddingBackend: 'provider',
      embedding_provider_id: 'prov-1',
      embedding_model_id: 'text-embedding-3-small',
    },
  })
}

// Non-zero defaults for the three fields this phase forwards, so a test that
// asserts on them fails on a dropped value rather than agreeing with the
// factory's zeros by coincidence.
function okOutcome({
  injectedAwareness = [{ id: 'haw_1', retrievalCount: 0 }],
  timings = { totalMs: 12, syncMs: 3, embedMs: 4, knnMs: 2, rankMs: 1 },
  bundleOverrides,
  ...over
}: {
  staleCounts?: Record<RetrievalType, number>
  injectedAwareness?: InjectedAwareness[]
  timings?: RetrievalTimings
  bundleOverrides?: Partial<Record<RetrievalType, RankedType>>
  keywordInjections?: KeywordInjection[]
} = {}): RetrievalSuccess {
  return retrievalSuccess({ ...over, injectedAwareness, timings, bundles: bundleOverrides })
}

function bumpEvent(id: string, priorCount = 0): PhaseEmittedEvent {
  return {
    type: 'delta_emitted',
    action: {
      kind: 'bumpAwarenessRetrieval',
      source: 'ai_classifier',
      payload: { branchId: 'b1', id, priorCount },
    },
  }
}

const OK_OUTCOME = okOutcome()

function storyRow(settings: StorySettings, id = 's1'): Story {
  return {
    id,
    title: 'A story',
    description: null,
    tags: [],
    coverAssetId: null,
    accentColor: null,
    status: 'active',
    favorite: 0,
    lastOpenedAt: null,
    definition,
    settings,
    createdAt: 1,
    updatedAt: 1,
    currentBranchId: 'b1',
  }
}

function entry(
  position: number,
  kind: StoryEntry['kind'],
  content: string,
  metadata: EntryMetadata | null = null,
): StoryEntry {
  return {
    id: `entry_${position}`,
    branchId: 'b1',
    position,
    kind,
    content,
    contentTokens: null,
    chapterId: null,
    metadata,
    createdAt: position,
  }
}

function meta(overrides: Partial<EntryMetadata> = {}): EntryMetadata {
  return { sceneEntities: [], currentLocationId: null, worldTime: 0, ...overrides }
}

function entity(id: string, kind: Entity['kind'], name: string): Entity {
  return {
    id,
    branchId: 'b1',
    kind,
    name,
    description: null,
    status: 'active',
    retiredReason: null,
    keywords: [],
    priority: 0,
    injectionMode: 'auto',
    nameCollisionFlag: 0,
    nameCollisionPartnerId: null,
    nameCollisionReason: null,
    state: null,
    tags: [],
    embeddingStale: 0,
    isLead: 0,
    createdAt: 1,
    updatedAt: 1,
  }
}

function seedOpenStory(
  opts: {
    settings?: Partial<StorySettings>
    entries?: StoryEntry[]
    entities?: Entity[]
    entriesBranch?: string
    storyId?: string
    definition?: Partial<Pick<StoryDefinition, 'mode' | 'narration'>>
  } = {},
): StorySettings {
  const settings: StorySettings = { ...STORY_SETTINGS_DEFAULTS, ...opts.settings }
  currentStoryStore.set({
    storyId: opts.storyId ?? 's1',
    branchId: 'b1',
    definition: { ...definition, ...opts.definition },
    settings,
  })
  hydrateEntries(phaseDb, opts.entriesBranch ?? 'b1', opts.entries ?? [])
  entitiesStore.hydrate('b1', opts.entities ?? [])
  vi.spyOn(storiesStore, 'getStories').mockReturnValue({
    rows: [storyRow(settings, opts.storyId ?? 's1')],
    openFailures: {},
  })
  return settings
}

function openOnBranch(branchId: string): void {
  const open = currentStoryStore.getCurrentStory()
  if (!open) throw new Error('seedOpenStory must run first')
  currentStoryStore.set({ ...open, branchId })
}

// Database-only, so a case can make the two sources disagree on purpose;
// seedOpenStory writes to both.
const seedDbEntries = (rows: StoryEntry[]) => phaseDb.db.insert(storyEntries).values(rows)

async function runRetrievalPhase(
  abortSignal = new AbortController().signal,
  runInTransaction: DbCtx['runInTransaction'] = async () => undefined,
  actionId = 'act_1',
  log: ReturnType<typeof spyLogger> = spyLogger(),
  branchId = 'b1',
): Promise<{
  result: PhaseResult
  events: PhaseEmittedEvent[]
  intermediates: Record<string, unknown>
  log: { [K in keyof Logger]: ReturnType<typeof vi.fn> }
}> {
  ensurePerTurnPipelineRegistered()
  const node = getPipeline(PER_TURN_KIND).phases.find((n) => n.name === RETRIEVAL_PHASE_NAME)
  if (!node || !('run' in node)) throw new Error('expected a single-run retrieval phase node')
  const intermediates: Record<string, unknown> = {}
  const gen = node.run(
    phaseContextFor({
      actionId,
      abortSignal,
      intermediates,
      log,
      db: phaseDb.db,
      runInTransaction,
      storyId: 's1',
      branchId,
    }),
  )
  const events: PhaseEmittedEvent[] = []
  let next = await gen.next()
  while (!next.done) {
    events.push(next.value)
    next = await gen.next()
  }
  return { result: next.value, events, intermediates, log }
}

function abortedSignal(): AbortSignal {
  const controller = new AbortController()
  controller.abort()
  return controller.signal
}

const EMPTY_SUMMARY = { pool: 0, kept: 0, selected: 0, tokens: 0, topScore: null }

function trace(id: string, finalScore: number, mmrRank: number): CandidateTrace {
  return {
    kind: 'lore',
    id,
    displayName: 'The drowned archive',
    sims: [0.71, 0.62, 0.53],
    simBlend: 0.64,
    recencyFactor: 0.98,
    pinSignal: 0.41,
    chaptersOld: 2,
    renderedText: 'Ledgers are kept below the waterline, where the tide reads them first.',
    kwBoostValue: 0.06,
    chapterBoostApplied: false,
    bypassTriggered: false,
    finalScore,
    mmrScore: 0.75 * finalScore,
    mmrRank,
    selected: true,
    dropReason: 'not_dropped',
    tokensEstimated: 12,
    embeddingStale: false,
  }
}

function scoredBundle(): RankedType {
  return {
    selected: [],
    traces: [trace('lo_1', 0.87, 0), trace('lo_2', 0.12, 1)],
    funnel: { poolSize: 9, preFilteredSize: 7, selectedCount: 3, tokensUsed: 145, typeBudget: 600 },
    pool: [],
  }
}

const QUERY_TEXTS = [
  'Mira opens the ledger and reads the tide marks aloud.',
  'Scene: the drowned archive. Present: Mira. Threads: the missing courier.',
  'A courier arrived at dusk carrying nothing but an empty seal case.',
] as const

const queryStack = (): QueryStack => {
  const specs = [
    { text: QUERY_TEXTS[0], source: 'user_action' },
    { text: QUERY_TEXTS[1], source: 'structural_digest' },
    { text: QUERY_TEXTS[2], source: 'piggyback_summary' },
  ] as const
  return {
    specs,
    slots: ['action', 'digest', 'summary'],
    presence: [true, true, true],
    embedTexts: [...QUERY_TEXTS],
  }
}

type CaptureRow = {
  branch_id: string
  target_entry_id: string
  captured_at: number
  capture_mode: string
  embedding_model_id: string | null
  failure_reason: string | null
  payload: Uint8Array
}

const captureRows = (sqlite: DatabaseSync): CaptureRow[] =>
  sqlite.prepare('SELECT * FROM probe_captures ORDER BY rowid').all() as CaptureRow[]

const payloadOf = (row: CaptureRow): ProbeCapturePayload =>
  decompressPayload(row.payload) as ProbeCapturePayload

// Captures commit through the run's own transaction handle, so a test that
// reads them back needs a real db behind that handle.
async function probeDb() {
  const testDb = await createTestDb()
  testDb.sqlite.exec(`
    INSERT INTO stories (id, title, created_at, updated_at) VALUES ('s1', 'A story', 1, 1);
    INSERT INTO branches (id, story_id, name, created_at) VALUES ('b1', 's1', 'main', 1);
  `)
  return testDb
}

// The effective gate as boot wires it: a thunk read on every call, so a case can flip it mid-pass.
let appGateOn = false
function setAppGate(enabled: boolean): void {
  appGateOn = enabled
  configureDiagnosticsGate({ isEnabled: () => appGateOn, isDebugEnabled: () => false })
}

// Every capture is keyed to the entry that drove the pass, so a probe test
// without one exercises the skip path instead of the write.
const seedProbeStory = (settings: Partial<StorySettings>): StorySettings =>
  seedOpenStory({
    settings,
    entries: [
      entry(1, 'opening', 'The keep stands.', meta()),
      entry(2, 'user_action', 'I draw the blade.', meta()),
    ],
  })

const TIMED_OUT_DETAIL = 'embed timed out after 300000ms'

// seedProbeStory's prompt window, as the capture prices it.
const BUFFER = 'The keep stands.\nI draw the blade.'

const embedderFailure = (reason: 'init' | 'call', detail: string): PhaseResult => ({
  status: 'failed',
  error: { kind: 'embedder', reason, detail, staleCount: null },
})

const CACHED_PROVIDER: ProviderInstance = {
  ...UNPROBED_PROVIDER,
  cachedModels: [
    { id: 'text-embedding-3-small', capabilities: { embedding: true, embeddingDim: 768 } },
  ],
}

/** A provider-backed probe story on seedProbeStory's two entries; the app gate is the case's. */
async function seedProbeProviderStory(
  providers: ProviderInstance[],
  settings: Partial<StorySettings> = {},
): Promise<void> {
  await hydrateAppSettings(async () => ({ ...APP_SETTINGS_DEFAULTS, providers }))
  seedProbeStory({
    probe_mode_active: true,
    embeddingBackend: 'provider',
    embedding_provider_id: 'prov-1',
    embedding_model_id: 'text-embedding-3-small',
    ...settings,
  })
}

const RESOLVED_ELSEWHERE: EmbedderConfigResolution = {
  ok: true,
  config: {
    backend: 'local',
    modelId: 'acme/resolved-model',
    dim: 384,
    documentPrefix: '',
    queryPrefix: '',
  },
}

function onlyCapture(sqlite: DatabaseSync): { row: CaptureRow; payload: ProbeCapturePayload } {
  const rows = captureRows(sqlite)
  expect(rows).toHaveLength(1)
  return { row: rows[0], payload: payloadOf(rows[0]) }
}

// probe.md → Failed captures: a pass that never built its queries captures the fixed slots, empty.
function expectNothingRanked(payload: ProbeCapturePayload): void {
  expect(payload.queries.map((q) => [q.source, q.text])).toEqual([
    ['user_action', ''],
    ['structural_digest', ''],
    ['piggyback_summary', ''],
  ])
  expect(payload.structural_floor).toEqual([])
  expect(payload.pools).toEqual({
    entities: [],
    lore: [],
    happenings: [],
    threads: [],
    chapters: [],
  })
  expect(payload.keyword_injections).toEqual([])
}

function storeChapter(sequenceNumber: number): StoreChapter {
  return {
    id: `chap_${sequenceNumber}`,
    branchId: 'b1',
    sequenceNumber,
    title: `Chapter ${sequenceNumber}`,
    summary: 'The keep held through the long winter.',
    theme: 'endurance',
    keywords: [],
    startEntryId: `entry_${sequenceNumber}`,
    endEntryId: `entry_${sequenceNumber}`,
    tokenCount: 1200,
    closedAt: sequenceNumber,
    embeddingStale: 0,
    createdAt: sequenceNumber,
    updatedAt: sequenceNumber,
    hasCloseReport: false,
    closeReportActionId: null,
  }
}

function loreWithVector(id: string): Candidate {
  return {
    kind: 'lore',
    id,
    displayName: 'The drowned archive',
    renderedText: 'Ledgers are kept below the waterline, where the tide reads them first.',
    sims: [0.71, 0.62, 0.53],
    vector: new Float32Array([0.6, 0.8]),
    chaptersOld: 2,
    pinSignal: 0.41,
    keywordHits: [],
    embeddingStale: false,
  }
}

// A pass that failed at KNN: its queries and floor were built, no pool had been ranked.
function knnPartial(): RetrievalPartial {
  const keep: Entity = {
    ...entity('loc_keep', 'location', 'The Keep'),
    state: { parent_location_id: null },
  }
  return retrievalPartial({
    stage: 'knn',
    queries: queryStack(),
    floor: buildStructuralFloor({
      entities: [keep],
      storeEntities: [keep],
      lore: [],
      threads: [],
      sceneEntityIds: [],
      currentLocationId: 'loc_keep',
      disabledPlaceIds: new Set(),
    }),
  })
}

function lastParams(): RetrievalParams {
  const call = runRetrievalMock.mock.calls.at(-1)
  if (!call) throw new Error('runRetrieval was never called')
  return call[1] as RetrievalParams
}

let phaseDb: PhaseDb

beforeAll(async () => {
  phaseDb = await createPhaseDb()
})

beforeEach(() => {
  resetPhaseDb(phaseDb)
  vi.restoreAllMocks()
  runRetrievalMock.mockReset().mockResolvedValue(OK_OUTCOME)
  refreshEmbeddingStatusMock.mockReset().mockResolvedValue(undefined)
  // Reset, not cleared: a clear keeps a queued mockImplementationOnce, which would leak into the
  // next case when the one that queued it fails early.
  composeRetrievalEmbedDepsMock.mockReset().mockImplementation(real.composeRetrievalEmbedDeps)
  storyVectorDimsMock.mockReset().mockResolvedValue([])
  resolveStorySwapConfigLiveMock.mockReset().mockImplementation(real.resolveStorySwapConfigLive)
  readPromptBufferMock.mockReset().mockImplementation(real.readPromptBuffer)
  readScanEntriesMock.mockReset().mockImplementation(real.readScanEntries)
  buildScanTextMock.mockReset().mockImplementation(real.buildScanText)
  countTokensMock.mockReset().mockImplementation(real.countTokens)
  tokenizer.failsOn = null
  vi.mocked(listInstalledLocal).mockReset()
  resetAllStores()
  __resetCaptureMode()
})

// A hook, not an inline call after the awaited phase: a mock that throws rejects
// that await, and fake timers left installed turn one failure into a cascade of
// unrelated ones. No-op when the test never installed them.
afterEach(() => {
  vi.useRealTimers()
  __resetRunTimeEmbeddingProbe()
  __resetDiagnosticsGate()
  __resetHttpCallKnownSecrets()
  appGateOn = false
})

describe('per-turn phase order (C6)', () => {
  it('inserts retrieval before narrative and after user-action-translation', () => {
    ensurePerTurnPipelineRegistered()
    const names = getPipeline(PER_TURN_KIND).phases.map((p) => p.name)
    expect(names).toContain(RETRIEVAL_PHASE_NAME)
    expect(names.indexOf(RETRIEVAL_PHASE_NAME)).toBeGreaterThan(
      names.indexOf('user-action-translation'),
    )
    expect(names.indexOf(RETRIEVAL_PHASE_NAME)).toBeLessThan(names.indexOf('narrative'))
  })

  it('leaves the piggyback fallback classifier after narrative', () => {
    ensurePerTurnPipelineRegistered()
    const names = getPipeline(PER_TURN_KIND).phases.map((p) => p.name)
    expect(names.indexOf('narrative')).toBeLessThan(names.indexOf('piggyback-fallback-classifier'))
  })

  it('declares no resolver inputs — retrieval makes no LLM call', () => {
    ensurePerTurnPipelineRegistered()
    const phases = getPipeline(PER_TURN_KIND).phases
    const retrieval = phases.find((p) => p.name === RETRIEVAL_PHASE_NAME)
    const narrative = phases.find((p) => p.name === 'narrative')
    expect(retrieval && 'resolves' in retrieval ? retrieval.resolves : undefined).toBeUndefined()
    // Positive control: `resolves` is a real, populated field on the phases that
    // DO make a call, so the assertion above discriminates rather than reading
    // a key the node shape never carries.
    expect(narrative && 'resolves' in narrative ? narrative.resolves : undefined).toEqual([
      { target: 'narrative' },
    ])
  })
})

describe('retrieval phase — store-desync guards', () => {
  it('fails when no story is open for the run branch', async () => {
    seedOpenStory({ storyId: 's2' })

    const { result } = await runRetrievalPhase()

    expect(result).toEqual({
      status: 'failed',
      error: { kind: 'orchestrator', detail: 'retrieval: no open story for branch' },
    })
    expect(runRetrievalMock).not.toHaveBeenCalled()
  })

  // Distinct from the story mismatch above: the open story is the right STORY on
  // the wrong BRANCH, and every other store here is loaded for the run's branch,
  // so only the branch arm of the guard can catch it.
  it('fails when the open story sits on another branch of the same story', async () => {
    seedOpenStory()
    openOnBranch('b-other')

    const { result } = await runRetrievalPhase()

    expect(result).toEqual({
      status: 'failed',
      error: { kind: 'orchestrator', detail: 'retrieval: no open story for branch' },
    })
    expect(runRetrievalMock).not.toHaveBeenCalled()
  })

  it('fails when the entries store is loaded for another branch', async () => {
    seedOpenStory({ entriesBranch: 'b-other' })

    const { result } = await runRetrievalPhase()

    expect(result).toEqual({
      status: 'failed',
      error: {
        kind: 'orchestrator',
        detail: 'retrieval: entries store loaded for another branch',
      },
    })
    expect(runRetrievalMock).not.toHaveBeenCalled()
  })
})

describe('retrieval phase — embedder config', () => {
  it('fails blocking when the embedder config does not resolve', async () => {
    seedOpenStory({ settings: { embeddingBackend: 'provider', embedding_provider_id: undefined } })

    const { result } = await runRetrievalPhase()

    expect(result).toEqual({
      status: 'failed',
      error: {
        kind: 'embedder',
        reason: 'init',
        detail: 'embedder not configured: no-provider',
        // Nothing counted anything — this failed before the dirty set was read.
        staleCount: null,
      },
    })
    expect(runRetrievalMock).not.toHaveBeenCalled()
  })

  it('fails blocking when the read dim is unknown and boot wired no run-time probe', async () => {
    await seedUnprobedProviderStory()

    const { result } = await runRetrievalPhase()

    // toEqual, not toMatchObject: only `detail` separates this from the config-resolution failure.
    expect(result).toEqual({
      status: 'failed',
      error: {
        kind: 'embedder',
        reason: 'init',
        detail:
          'embedder dim probe failed for model text-embedding-3-small: run-time embedding probe not configured',
        staleCount: null,
      },
    })
    expect(runRetrievalMock).not.toHaveBeenCalled()
    expect(listInstalledLocal).not.toHaveBeenCalled()
  })

  it('runs the pass on a resolvable local config', async () => {
    seedOpenStory()

    const { result } = await runRetrievalPhase()

    expect(result).toEqual({ status: 'completed' })
    expect(runRetrievalMock).toHaveBeenCalledTimes(1)
  })

  it("fails blocking when the story's local model is not installed", async () => {
    seedOpenStory()
    vi.mocked(listInstalledLocal).mockResolvedValueOnce([])

    const { result } = await runRetrievalPhase()

    expect(result).toEqual({
      status: 'failed',
      error: {
        kind: 'embedder',
        reason: 'init',
        detail: 'embedder not configured: model-not-installed',
        staleCount: null,
      },
    })
    expect(runRetrievalMock).not.toHaveBeenCalled()
  })

  it('reports a cancel that lands during the listing as aborted, not as an embedder failure', async () => {
    seedOpenStory()
    const controller = new AbortController()
    let releaseListing!: () => void
    vi.mocked(listInstalledLocal).mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          releaseListing = () => resolve([])
        }),
    )

    const phase = runRetrievalPhase(controller.signal)
    await vi.waitFor(() => expect(listInstalledLocal).toHaveBeenCalled())
    controller.abort()
    releaseListing()
    const { result } = await phase

    expect(result).toEqual({ status: 'aborted' })
    expect(runRetrievalMock).not.toHaveBeenCalled()
  })

  it('reports a cancel as aborted when the listing it landed during then rejects', async () => {
    seedOpenStory()
    const controller = new AbortController()
    let failListing!: (error: Error) => void
    vi.mocked(listInstalledLocal).mockImplementationOnce(
      () =>
        new Promise((_resolve, reject) => {
          failListing = reject
        }),
    )

    const phase = runRetrievalPhase(controller.signal)
    await vi.waitFor(() => expect(listInstalledLocal).toHaveBeenCalled())
    controller.abort()
    failListing(new EmbedderInitError('listing failed'))
    const { result } = await phase

    expect(result).toEqual({ status: 'aborted' })
    expect(runRetrievalMock).not.toHaveBeenCalled()
  })

  // Not read as "not installed": a failed read says nothing about what is on disk.
  it('rethrows a failed read of the installed models out of the phase', async () => {
    seedOpenStory()
    vi.mocked(listInstalledLocal).mockRejectedValueOnce(new EmbedderInitError('listing failed'))

    await expect(runRetrievalPhase()).rejects.toThrow('listing failed')
    expect(runRetrievalMock).not.toHaveBeenCalled()
  })
})

describe('retrieval phase — the run-time dim probe', () => {
  it('probes once under the bound the pass then runs under, and reads at the probed dim', async () => {
    await seedUnprobedProviderStory()
    const probe = vi.fn<RunTimeEmbeddingProbe>(async () => ({ ok: true, dim: 1536, ms: 3 }))
    configureRunTimeEmbeddingProbe(probe)

    const { result } = await runRetrievalPhase()

    expect(result).toEqual({ status: 'completed' })
    expect(probe).toHaveBeenCalledTimes(1)
    expect(probe.mock.calls[0]?.[0]).toBe(appSettingsStore.getAppSettings().providers[0])
    expect(probe.mock.calls[0]?.[1]).toBe('text-embedding-3-small')
    expect(probe.mock.calls[0]?.[3]).toBe('act_1')
    const deps = runRetrievalMock.mock.calls.at(-1)?.[0] as { abortSignal?: AbortSignal }
    // One bound: the signal the probe ran under is the one the pass runs under.
    expect(deps.abortSignal).toBe(probe.mock.calls[0]?.[2])
    expect(lastParams().dim).toBe(1536)
  })

  it('disposes the bound when a failed probe ends the phase before the pass', async () => {
    await seedUnprobedProviderStory()
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    let armed = -1
    configureRunTimeEmbeddingProbe(async () => {
      armed = vi.getTimerCount()
      return { ok: false, kind: 'call', message: 'HTTP 503' }
    })

    const { result } = await runRetrievalPhase()

    expect(result).toEqual({
      status: 'failed',
      error: {
        kind: 'embedder',
        reason: 'init',
        detail: 'embedder dim probe failed for model text-embedding-3-small: HTTP 503',
        staleCount: null,
      },
    })
    expect(armed).toBe(1)
    expect(vi.getTimerCount()).toBe(0)
    expect(runRetrievalMock).not.toHaveBeenCalled()
  })

  it('reports a cancel that lands during the probe as aborted, running no pass', async () => {
    await seedUnprobedProviderStory()
    const controller = new AbortController()
    configureRunTimeEmbeddingProbe(async () => {
      controller.abort()
      return { ok: false, kind: 'call', message: 'This operation was aborted' }
    })

    const { result } = await runRetrievalPhase(controller.signal)

    expect(result).toEqual({ status: 'aborted' })
    expect(runRetrievalMock).not.toHaveBeenCalled()
  })

  // The bound aborting is no cancel: only the turn's own signal ends the phase aborted.
  it('fails the run as init, not as a stop, on a probe the bound cut off', async () => {
    await seedUnprobedProviderStory()
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    configureRunTimeEmbeddingProbe(async (_provider, _modelId, signal) => {
      vi.advanceTimersByTime(300_000)
      return { ok: false, kind: 'call', message: signal.aborted ? 'bounded' : 'unbounded' }
    })

    const { result } = await runRetrievalPhase()

    expect(result).toEqual({
      status: 'failed',
      error: {
        kind: 'embedder',
        reason: 'init',
        detail: 'embedder dim probe failed for model text-embedding-3-small: bounded',
        staleCount: null,
      },
    })
    expect(runRetrievalMock).not.toHaveBeenCalled()
  })
})

describe('retrieval phase — blocking failure mapping', () => {
  it('maps an init failure with a stale-row magnitude field by field', async () => {
    seedOpenStory()
    runRetrievalMock.mockResolvedValue(
      retrievalFailure({ reason: 'init', detail: 'no embedder integration', staleCount: 7 }),
    )

    const { result } = await runRetrievalPhase()

    expect(result).toEqual({
      status: 'failed',
      error: {
        kind: 'embedder',
        reason: 'init',
        detail: 'no embedder integration',
        staleCount: 7,
      },
    })
  })

  // Second arm so no field can be hardcoded: reason, detail and staleCount all
  // differ from the case above.
  it('maps a call failure whose magnitude is unknown', async () => {
    seedOpenStory()
    runRetrievalMock.mockResolvedValue(
      retrievalFailure({ reason: 'call', detail: 'query embed served dim 512', staleCount: null }),
    )

    const { result } = await runRetrievalPhase()

    expect(result).toEqual({
      status: 'failed',
      error: {
        kind: 'embedder',
        reason: 'call',
        detail: 'query embed served dim 512',
        staleCount: null,
      },
    })
  })

  it('stashes nothing on the intermediates when the pass fails', async () => {
    seedOpenStory()
    runRetrievalMock.mockResolvedValue(
      retrievalFailure({ reason: 'call', detail: 'boom', staleCount: null }),
    )

    const { intermediates, events } = await runRetrievalPhase()

    expect(intermediates).toEqual({})
    // Failure returns, never emits: a `recoverable_error` event here would let
    // the orchestrator keep the turn running past a blocking embed failure.
    expect(events).toEqual([])
  })
})

describe('retrieval phase — pass faults', () => {
  // generation-pipeline.md → Fatal error categories: the run files a fault by what was thrown,
  // and the wrapper would read as a new error class nobody routes.
  it('rejects with the fault the pass wrapped, never the wrapper', async () => {
    seedOpenStory()
    const locked = new Error('SQLITE_BUSY: database is locked')
    runRetrievalMock.mockRejectedValue(
      new RetrievalFaultError(locked, retrievalPartial({ stage: 'knn' })),
    )

    await expect(runRetrievalPhase()).rejects.toBe(locked)
  })

  it('rethrows any other throw from the pass block as it was', async () => {
    seedOpenStory()
    const bug = new TypeError('cannot read properties of undefined')
    runRetrievalMock.mockRejectedValue(bug)

    await expect(runRetrievalPhase()).rejects.toBe(bug)
  })
})

describe('retrieval phase — success', () => {
  it('stashes the outcome for the narrative phase and bumps the injected awareness row', async () => {
    seedOpenStory()

    const { result, events, intermediates } = await runRetrievalPhase()

    expect(result).toEqual({ status: 'completed' })
    expect(intermediates[RETRIEVAL_INTERMEDIATE_KEY]).toBe(OK_OUTCOME)
    expect(events).toEqual([bumpEvent('haw_1')])
  })

  it('bumps every injected awareness row, one delta each', async () => {
    seedOpenStory()
    runRetrievalMock.mockResolvedValue(
      okOutcome({
        injectedAwareness: [
          { id: 'haw_1', retrievalCount: 0 },
          { id: 'haw_2', retrievalCount: 3 },
          { id: 'haw_3', retrievalCount: 0 },
        ],
      }),
    )

    const { events } = await runRetrievalPhase()

    // haw_2's prior is 3, not 0: the handler no longer reads the row, so a phase
    // that dropped the count would bump it from the wrong base.
    expect(events).toEqual([bumpEvent('haw_1'), bumpEvent('haw_2', 3), bumpEvent('haw_3')])
  })

  // outcome.timings measures the pass and is computed before the bumps, so the
  // dispatch cost was invisible to the one log AC7 added for per-turn cost. The
  // orchestrator suspends this generator while it applies each delta, so the
  // span covers the handler reads and transactions, not just the yields.
  it('reports the bump dispatch span apart from the pass timing', async () => {
    seedOpenStory()
    runRetrievalMock.mockResolvedValue(
      okOutcome({
        injectedAwareness: [
          { id: 'haw_1', retrievalCount: 0 },
          { id: 'haw_2', retrievalCount: 3 },
          { id: 'haw_3', retrievalCount: 0 },
        ],
      }),
    )

    const { log } = await runRetrievalPhase()

    expect(log.debug).toHaveBeenCalledWith('retrieval.bump_dispatch', {
      count: 3,
      ms: expect.any(Number) as unknown as number,
    })
  })

  // Not a degenerate shape: runRetrieval admits a common-knowledge happening
  // with no in-scene awareness row, so a turn can select happenings and still
  // report no ids to bump.
  it('emits nothing when the pass injected no awareness rows', async () => {
    seedOpenStory()
    runRetrievalMock.mockResolvedValue(okOutcome({ injectedAwareness: [] }))

    const { result, events, log } = await runRetrievalPhase()

    expect(result).toEqual({ status: 'completed' })
    expect(events).toEqual([])
    // No bumps, no span — an empty measurement is noise in the log.
    expect(log.debug).not.toHaveBeenCalledWith(
      'retrieval.bump_dispatch',
      expect.anything() as unknown as Record<string, unknown>,
    )
  })

  it('hands the pass the full dep surface, not just the query embedder', async () => {
    seedOpenStory()

    await runRetrievalPhase()

    const deps = runRetrievalMock.mock.calls.at(-1)?.[0] as Record<string, unknown>
    // Key-set equality, not spot checks: the embed trio arrives as one spread,
    // so dropping it leaves queryAll/runInTransaction in place and every
    // params-shaped assertion in this file still green.
    expect(Object.keys(deps).sort()).toEqual([
      'abortSignal',
      'embedRows',
      'embedTexts',
      'loadStaleRows',
      'onRowsSynced',
      'queryAll',
      'revalidateRows',
      'runInTransaction',
    ])
    for (const key of [
      'embedRows',
      'embedTexts',
      'loadStaleRows',
      'queryAll',
      // Without it the sync stage re-embeds rows whose vector already matches, silently.
      'revalidateRows',
      'runInTransaction',
    ])
      expect(typeof deps[key]).toBe('function')
  })

  it("composes the embed deps under the run's action id", async () => {
    seedOpenStory()

    await runRetrievalPhase()

    expect(composeRetrievalEmbedDepsMock).toHaveBeenCalledTimes(1)
    expect(composeRetrievalEmbedDepsMock).toHaveBeenCalledWith(
      expect.objectContaining({ backend: 'local' }),
      'act_1',
    )
  })
})

describe('retrieval phase — abort', () => {
  it('aborts before the pass when the turn was cancelled during the lazy import', async () => {
    seedOpenStory()

    const { result } = await runRetrievalPhase(abortedSignal())

    expect(result).toEqual({ status: 'aborted' })
    expect(runRetrievalMock).not.toHaveBeenCalled()
  })

  // An expiry aborts the pass the same way a cancel does, so reading the bounded
  // signal after it would report every stalled provider as a user cancel: draft
  // restored, no error, no Switch embedder, retrying into the same dead endpoint.
  it('reports a timed-out embed as a blocking failure, not as a cancel', async () => {
    seedOpenStory()
    vi.useFakeTimers()
    runRetrievalMock.mockImplementation(async (deps: { abortSignal?: AbortSignal }) => {
      vi.advanceTimersByTime(300_000)
      if (deps.abortSignal?.aborted !== true) throw new Error('expected the bounded signal to fire')
      return retrievalFailure({ reason: 'call', detail: 'aborted', staleCount: null })
    })

    const { result } = await runRetrievalPhase()

    expect(result).toMatchObject({
      status: 'failed',
      error: { kind: 'embedder', reason: 'call', detail: 'embed timed out after 300000ms' },
    })
  })

  it('reports an embed the expired bound cancelled as its timeout, not as a stop', async () => {
    seedOpenStory()
    vi.useFakeTimers()
    runRetrievalMock.mockImplementation(async () => {
      vi.advanceTimersByTime(300_000)
      const { partial } = retrievalFailure({ reason: 'call', detail: 'x', staleCount: null })
      return { ok: false, cancelled: true, partial }
    })

    const { result } = await runRetrievalPhase()

    expect(result).toMatchObject({
      status: 'failed',
      error: { kind: 'embedder', reason: 'call', detail: 'embed timed out after 300000ms' },
    })
  })

  it('counts no stale rows for an embed the expired bound cancelled', async () => {
    seedOpenStory()
    vi.useFakeTimers()
    runRetrievalMock.mockImplementation(async () => {
      vi.advanceTimersByTime(300_000)
      const { partial } = retrievalFailure({ reason: 'call', detail: 'x', staleCount: 3 })
      return { ok: false, cancelled: true, partial }
    })

    const { result } = await runRetrievalPhase()

    expect(result).toEqual({
      status: 'failed',
      error: {
        kind: 'embedder',
        reason: 'call',
        detail: 'embed timed out after 300000ms',
        staleCount: null,
      },
    })
  })

  // The bound ends a stall, and a pass that came back isn't one.
  it('completes a pass that succeeds after the bound expired', async () => {
    seedOpenStory()
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    let expired: boolean | undefined
    runRetrievalMock.mockImplementation(async (deps) => {
      vi.advanceTimersByTime(300_000)
      expired = deps.abortSignal?.aborted
      return OK_OUTCOME
    })

    const { result, intermediates } = await runRetrievalPhase()

    expect(expired).toBe(true)
    expect(result).toEqual({ status: 'completed' })
    expect(intermediates[RETRIEVAL_INTERMEDIATE_KEY]).toBe(OK_OUTCOME)
  })

  it('aborts after a pass the cancel landed mid-way through, stashing nothing', async () => {
    seedOpenStory()
    const controller = new AbortController()
    runRetrievalMock.mockImplementation(async () => {
      controller.abort()
      return OK_OUTCOME
    })

    const { result, events, intermediates } = await runRetrievalPhase(controller.signal)

    // Distinct from the case above: the pass DID run, so only the poll after it
    // can catch this.
    expect(runRetrievalMock).toHaveBeenCalledTimes(1)
    expect(result).toEqual({ status: 'aborted' })
    expect(intermediates).toEqual({})
    // The outcome reported haw_1 as injected; the bumps sit downstream of the
    // poll so a cancelled turn leaves no counter for reverse-replay to walk back.
    expect(events).toEqual([])
  })

  it('emits no awareness bumps when cancel lands during probe capture persistence', async () => {
    const { runInTransaction } = await probeDb()
    setAppGate(true)
    seedProbeStory({ probe_mode_active: true })
    const controller = new AbortController()
    let markCaptureStarted!: () => void
    const captureStarted = new Promise<void>((resolve) => {
      markCaptureStarted = resolve
    })
    let releaseCapture!: () => void
    const capturePending = new Promise<void>((resolve) => {
      releaseCapture = resolve
    })
    const controlledCaptureWrite: DbCtx['runInTransaction'] = async (ops) => {
      markCaptureStarted()
      await capturePending
      await runInTransaction(ops)
    }

    const phase = runRetrievalPhase(controller.signal, controlledCaptureWrite)
    await captureStarted
    controller.abort()
    releaseCapture()
    const { result, events } = await phase

    expect(events).toEqual([])
    expect(result).toEqual({ status: 'aborted' })
  })

  it('reports a cancelled turn as aborted even when the pass also failed', async () => {
    seedOpenStory()
    const controller = new AbortController()
    runRetrievalMock.mockImplementation(async () => {
      controller.abort()
      return retrievalFailure({ reason: 'call', detail: 'boom', staleCount: null })
    })

    const { result, log } = await runRetrievalPhase(controller.signal)

    // Same precedence as narrativePhase: a cancel outranks whatever the work it
    // cancelled reported, so a stopped turn raises no failure banner.
    expect(result).toEqual({ status: 'aborted' })
    expect(log.warn).not.toHaveBeenCalled()
  })

  it('completes the same pass when nothing cancels it', async () => {
    seedOpenStory()

    const { result, intermediates } = await runRetrievalPhase()

    expect(result).toEqual({ status: 'completed' })
    expect(intermediates[RETRIEVAL_INTERMEDIATE_KEY]).toBe(OK_OUTCOME)
    expect(runRetrievalMock).toHaveBeenCalledWith(
      expect.objectContaining({ onRowsSynced: expect.any(Function) }),
      expect.anything(),
    )
  })

  // The hook runs after the sync stage has committed, so a rejected recount must
  // not fail a turn that can still complete — and must not vanish either.
  it('survives a post-sync recount that rejects, warning instead of failing', async () => {
    seedOpenStory()
    refreshEmbeddingStatusMock.mockRejectedValue(new Error('recount hit a locked db'))
    runRetrievalMock.mockImplementation(async (deps: { onRowsSynced?: () => Promise<void> }) => {
      await deps.onRowsSynced?.()
      return OK_OUTCOME
    })

    const { result, log } = await runRetrievalPhase()

    expect(result).toEqual({ status: 'completed' })
    expect(log.warn).toHaveBeenCalledWith('retrieval.status_refresh_failed', {
      detail: 'recount hit a locked db',
    })
  })
})

describe('retrieval phase — diagnostics', () => {
  it('warns with the failure magnitude when the pass fails', async () => {
    seedOpenStory()
    runRetrievalMock.mockResolvedValue(
      retrievalFailure({ reason: 'call', detail: 'embedder session died', staleCount: 4 }),
    )

    const { log } = await runRetrievalPhase()

    expect(log.warn).toHaveBeenCalledWith('retrieval.embed_failed', {
      reason: 'call',
      staleCount: 4,
    })
  })

  it('trips on rows the blocking sync stage left stale', async () => {
    seedOpenStory()
    const counts = { entities: 0, lore: 3, happenings: 0, threads: 0, chapters: 0 }
    runRetrievalMock.mockResolvedValue(okOutcome({ staleCounts: counts }))

    const { result, log } = await runRetrievalPhase()

    expect(log.warn).toHaveBeenCalledWith('retrieval.stale_after_sync', counts)
    // A tripwire, not a gate: the turn still goes through.
    expect(result).toEqual({ status: 'completed' })
  })

  it('stays quiet when every count is zero', async () => {
    seedOpenStory()

    const { log } = await runRetrievalPhase()

    expect(log.warn).not.toHaveBeenCalled()
  })

  // A budget below its type's overhead drops every candidate as too large and
  // seats nothing, which no prompt and no error surface ever shows. Canon wants
  // it reported (retrieval.md → Budget-fill termination).
  it('warns when a type ranked candidates and seated none of them', async () => {
    seedOpenStory()
    runRetrievalMock.mockResolvedValue(
      okOutcome({
        bundleOverrides: {
          happenings: {
            selected: [],
            traces: [],
            funnel: {
              poolSize: 12,
              preFilteredSize: 12,
              selectedCount: 0,
              tokensUsed: 0,
              typeBudget: 3,
            },
            // Deliberately unpopulated: the diagnostic under test reads only `funnel`.
            pool: [],
          },
        },
      }),
    )

    const { result, log } = await runRetrievalPhase()

    expect(log.warn).toHaveBeenCalledWith('retrieval.type_seated_nothing', {
      type: 'happenings',
      poolSize: 12,
      typeBudget: 3,
    })
    // A signal, not a gate.
    expect(result).toEqual({ status: 'completed' })
  })

  // retrieval.md → Budget-fill termination: such a row is skipped permanently, and an entity's
  // state makes the most fully described one the likeliest; the log is all that says so.
  it('warns once per row larger than its whole type budget, ranked or keyword-seated', async () => {
    seedOpenStory({
      settings: {
        retrievalBudgets: {
          entities: 100,
          lore: 50,
          happenings: 1500,
          threads: 400,
          chapters: 600,
        },
      },
    })
    const cut = (id: string, tokens: number, seated = false): KeywordInjection => ({
      row: {
        kind: 'entity',
        id,
        displayName: 'Kael',
        renderedText: 'Kael',
        entity: {
          kind: 'character',
          name: 'Kael',
          description: null,
          status: 'active',
          state: emptyEntityView('character'),
        },
      },
      terms: ['kael'],
      priority: 0,
      tokensEstimated: tokens,
      seated,
    })
    runRetrievalMock.mockResolvedValue(
      okOutcome({
        bundleOverrides: {
          lore: {
            ...scoredBundle(),
            traces: [
              {
                ...trace('lo_big', 0.5, 0),
                dropReason: 'candidate_too_large',
                tokensEstimated: 80,
              },
              { ...trace('lo_ok', 0.4, 1), dropReason: 'over_budget', tokensEstimated: 30 },
            ],
          },
        },
        keywordInjections: [
          cut('char_big', 140),
          cut('char_ok', 60, true),
          // The same oversized lore row, matched by keyword too: one warning, not two.
          {
            row: {
              kind: 'lore',
              id: 'lo_big',
              displayName: 'The drowned archive',
              renderedText: '',
            },
            terms: ['archive'],
            priority: 0,
            tokensEstimated: 80,
            seated: false,
          },
        ],
      }),
    )

    const { log } = await runRetrievalPhase()

    const warned = vi
      .mocked(log.warn)
      .mock.calls.filter(([event]) => event === 'retrieval.candidate_too_large')
      .map(([, detail]) => detail)
    expect(warned).toEqual([
      { type: 'lore', id: 'lo_big', name: 'The drowned archive', tokens: 80, typeBudget: 50 },
      { type: 'entities', id: 'char_big', name: 'Kael', tokens: 140, typeBudget: 100 },
    ])
  })

  // Only keyword injection seats this row, so its type comes off the row alone.
  it('warns of a keyword-seated lore row larger than the lore budget', async () => {
    seedOpenStory({
      settings: {
        retrievalBudgets: {
          entities: 100,
          lore: 50,
          happenings: 1500,
          threads: 400,
          chapters: 600,
        },
      },
    })
    runRetrievalMock.mockResolvedValue(
      okOutcome({
        keywordInjections: [
          {
            row: { kind: 'lore', id: 'lo_kw', displayName: 'The Flood Accord', renderedText: '' },
            terms: ['accord'],
            priority: 0,
            tokensEstimated: 80,
            seated: false,
          },
        ],
      }),
    )

    const { log } = await runRetrievalPhase()

    const warned = vi
      .mocked(log.warn)
      .mock.calls.filter(([event]) => event === 'retrieval.candidate_too_large')
      .map(([, detail]) => detail)
    expect(warned).toEqual([
      { type: 'lore', id: 'lo_kw', name: 'The Flood Accord', tokens: 80, typeBudget: 50 },
    ])
  })

  // The empty-pool case is a cold start, not a misconfiguration.
  it('stays quiet when a type had no candidates to seat', async () => {
    seedOpenStory()

    const { log } = await runRetrievalPhase()

    expect(log.warn).not.toHaveBeenCalledWith(
      'retrieval.type_seated_nothing',
      expect.anything() as unknown as Record<string, unknown>,
    )
  })

  // AC7: the per-turn cost has to be observable against the PoC baseline, which
  // is a per-KNN-query figure — so the breakdown reaches the log, not just a total.
  it('logs the pass timing the run reported, breakdown included', async () => {
    seedOpenStory()
    const timings = { totalMs: 91, syncMs: 40, embedMs: 30, knnMs: 15, rankMs: 5 }
    runRetrievalMock.mockResolvedValue(okOutcome({ timings }))

    const { log } = await runRetrievalPhase()

    expect(log.debug).toHaveBeenCalledWith('retrieval.timing', timings)
  })

  it('logs no timing for a pass that failed before it produced one', async () => {
    seedOpenStory()
    runRetrievalMock.mockResolvedValue(
      retrievalFailure({ reason: 'call', detail: 'embedder session died', staleCount: 4 }),
    )

    const { log } = await runRetrievalPhase()

    expect(log.debug).not.toHaveBeenCalledWith('retrieval.timing', expect.anything())
  })

  it("summarizes every type's funnel and its top score", async () => {
    seedOpenStory()
    runRetrievalMock.mockResolvedValue(okOutcome({ bundleOverrides: { lore: scoredBundle() } }))

    const { log } = await runRetrievalPhase()

    expect(log.debug).toHaveBeenCalledWith('retrieval.scores', {
      perType: {
        entities: EMPTY_SUMMARY,
        // Every number distinct, and the second trace scores lower than the
        // first: a summary reading the wrong funnel field or the wrong end of
        // the MMR order cannot agree with this by coincidence.
        lore: { pool: 9, kept: 7, selected: 3, tokens: 145, topScore: 0.87 },
        happenings: EMPTY_SUMMARY,
        threads: EMPTY_SUMMARY,
        chapters: EMPTY_SUMMARY,
      },
    })
  })

  it('logs no score summary for a pass that ranked nothing', async () => {
    seedOpenStory()
    runRetrievalMock.mockResolvedValue(
      retrievalFailure({ reason: 'call', detail: 'embedder session died', staleCount: 4 }),
    )

    const { log } = await runRetrievalPhase()

    expect(log.debug).not.toHaveBeenCalledWith('retrieval.scores', expect.anything())
  })
})

describe('retrieval phase — RetrievalParams assembly', () => {
  it('carries the branch, the resolved model and its read dim', async () => {
    seedOpenStory({ entries: [entry(1, 'user_action', 'I draw the blade.', meta())] })

    await runRetrievalPhase()

    expect(lastParams()).toMatchObject({
      branchId: 'b1',
      modelId: 'Xenova/all-MiniLM-L6-v2',
      dim: 384,
    })
  })

  // Second model so neither field can be a constant that happens to match the
  // default story: both the id and the dim move together with the setting.
  it('follows the story to another catalog model and its dim family', async () => {
    seedOpenStory({ settings: { embedding_model_id: 'onnx-community/embeddinggemma-300m-ONNX' } })

    await runRetrievalPhase()

    expect(lastParams()).toMatchObject({
      modelId: 'onnx-community/embeddinggemma-300m-ONNX',
      dim: 768,
    })
  })

  // retrieval.md → Pool exclusions: the places effectively disabled around the scene's location,
  // the same one the prompt's map is built from.
  // The pass builds its views from these: source rows carry no state.
  it("passes the branch's store entities to the pass", async () => {
    seedOpenStory({
      entities: [
        entity('char_hero', 'character', 'Kael'),
        entity('loc_keep', 'location', 'The Keep'),
      ],
    })

    await runRetrievalPhase()

    expect(lastParams().storeEntities.map((e) => e.id)).toEqual(['char_hero', 'loc_keep'])
  })

  // The sync scope is no longer passed alongside the branch — runRetrieval
  // derives it from this one field, so the pair cannot disagree. Pinning the
  // field is all that is left to get wrong here.
  it('names the branch being read exactly once', async () => {
    seedOpenStory()

    await runRetrievalPhase()

    expect(lastParams().branchId).toBe('b1')
    expect(runRetrievalMock.mock.calls.at(-1)?.[0]).not.toHaveProperty('branchIds')
  })

  // Every value differs from STORY_SETTINGS_DEFAULTS, so reading the constant fails here.
  it('passes the story keywordRetrieval block through to the pass', async () => {
    seedOpenStory({
      settings: {
        keywordRetrieval: {
          mode: 'inject',
          budgetShare: 0.25,
          scanEntries: 3,
          cascade: true,
          cascadeMaxDepth: 4,
        },
      },
    })

    await runRetrievalPhase()

    // scanEntries absent on purpose: readScanEntries spent it; lib/retrieval omits it.
    expect(lastParams().keywordRetrieval).toEqual({
      mode: 'inject',
      budgetShare: 0.25,
      cascade: true,
      cascadeMaxDepth: 4,
    })
  })

  it("takes the budgets from the story's settings, not the code defaults", async () => {
    seedOpenStory({
      settings: {
        retrievalBudgets: { entities: 11, lore: 22, happenings: 33, threads: 44, chapters: 55 },
      },
    })

    await runRetrievalPhase()

    expect(lastParams().budgets).toEqual({
      entities: 11,
      lore: 22,
      happenings: 33,
      threads: 44,
      chapters: 55,
    })
  })

  // The pools are scoped to the scene the prompt shows, which
  // generation-context takes off the last AI-authored row. The tail carries a
  // different scene here, so a phase still reading it fails.
  it('takes the scene and location off the last narrative entry, narrowing characters by kind', async () => {
    seedOpenStory({
      entities: [
        entity('char_hero', 'character', 'Kael'),
        entity('item_blade', 'item', 'Blade'),
        entity('loc_keep', 'location', 'The Keep'),
        entity('loc_road', 'location', 'The Road'),
      ],
      entries: [
        entry(
          1,
          'ai_reply',
          'The keep swallows the light.',
          meta({
            sceneEntities: ['char_hero', 'item_blade'],
            currentLocationId: 'loc_keep',
          }),
        ),
        entry(
          2,
          'user_action',
          'I draw the blade.',
          meta({ sceneEntities: ['loc_road'], currentLocationId: 'loc_road' }),
        ),
      ],
    })

    await runRetrievalPhase()

    const params = lastParams()
    // Positive control on both sides of the kind filter: the item is in the
    // scene set and out of the character set, so a filter that passed
    // everything (or nothing) fails here.
    expect(params.sceneEntityIds).toEqual(['char_hero', 'item_blade'])
    expect(params.sceneCharacterIds).toEqual(['char_hero'])
    expect(params.currentLocationId).toBe('loc_keep')
  })

  // retrieval.md → POV-awareness scope: the lead joins where the story is told from their side.
  describe('the lead in the awareness scope', () => {
    const offScene = (
      over: Partial<Pick<StoryDefinition, 'mode' | 'narration'>>,
      heroFlag: Entity['isLead'] = 1,
    ) => {
      seedOpenStory({
        definition: over,
        entities: [
          { ...entity('char_hero', 'character', 'Kael'), isLead: heroFlag },
          entity('char_mora', 'character', 'Mora'),
        ],
        entries: [entry(1, 'ai_reply', 'Mora waits.', meta({ sceneEntities: ['char_mora'] }))],
      })
    }

    it.each([
      ['adventure', 'third'],
      ['creative', 'first'],
      ['creative', 'second'],
    ] as const)(
      'joins in %s, %s person, though the scene leaves them out',
      async (mode, narration) => {
        offScene({ mode, narration })
        await runRetrievalPhase()
        expect(lastParams().sceneCharacterIds).toEqual(['char_mora', 'char_hero'])
        expect(lastParams().sceneEntityIds).toEqual(['char_mora'])
      },
    )

    it('stays out in a creative story told in the third person', async () => {
      offScene({ mode: 'creative', narration: 'third' })
      await runRetrievalPhase()
      expect(lastParams().sceneCharacterIds).toEqual(['char_mora'])
    })

    it('counts once when the scene already has them', async () => {
      seedOpenStory({
        entities: [{ ...entity('char_hero', 'character', 'Kael'), isLead: 1 }],
        entries: [entry(1, 'ai_reply', 'Kael waits.', meta({ sceneEntities: ['char_hero'] }))],
      })
      await runRetrievalPhase()
      expect(lastParams().sceneCharacterIds).toEqual(['char_hero'])
    })

    it('stays out when no row on the branch carries the flag', async () => {
      offScene({ mode: 'adventure', narration: 'second' }, 0)
      await runRetrievalPhase()
      expect(lastParams().sceneCharacterIds).toEqual(['char_mora'])
    })
  })

  it('falls back to an empty scene when the branch has no entries at all', async () => {
    seedOpenStory()

    await runRetrievalPhase()

    expect(lastParams()).toMatchObject({
      sceneEntityIds: [],
      sceneCharacterIds: [],
      currentLocationId: null,
    })
  })

  it("takes Q1 from the turn's own user action", async () => {
    seedOpenStory({
      entries: [
        entry(1, 'opening', 'The keep stands.', meta()),
        entry(2, 'user_action', 'I draw the blade.', meta()),
      ],
    })

    await runRetrievalPhase()

    expect(lastParams().query.userAction).toBe('I draw the blade.')
  })

  it('leaves Q1 empty rather than reaching back when the tail is not a user action', async () => {
    seedOpenStory({
      entries: [
        entry(1, 'user_action', 'I draw the blade.', meta()),
        entry(2, 'ai_reply', 'Steel sings.', meta()),
      ],
    })

    await runRetrievalPhase()

    expect(lastParams().query.userAction).toBe('')
  })

  // readSceneSource's NARRATIVE_KINDS filter also feeds Q2's scene entities and
  // location; narrowing it to ai_reply alone would silently miss every opening row.
  it("reads the opening entry's metadata when no ai_reply exists yet", async () => {
    seedOpenStory({
      entries: [
        entry(
          1,
          'opening',
          'The keep stands against the ash.',
          meta({ summary: 'The keep endures.' }),
        ),
        entry(2, 'user_action', 'I draw the blade.', meta()),
      ],
    })

    await runRetrievalPhase()

    expect(lastParams().query.piggybackSummary).toBe('The keep endures.')
  })

  it('leaves the piggyback summary null when the branch carries no narrative entry', async () => {
    seedOpenStory({ entries: [entry(1, 'user_action', 'I draw the blade.', meta())] })

    await runRetrievalPhase()

    expect(lastParams().query.piggybackSummary).toBeNull()
  })

  it("carries the last narrative entry's piggyback summary through to Q3", async () => {
    seedOpenStory({
      entries: [
        entry(1, 'ai_reply', 'Steel sings.', meta({ summary: 'Kael drew on the guard.' })),
        entry(2, 'user_action', 'I press the attack.', meta()),
      ],
    })

    await runRetrievalPhase()

    expect(lastParams().query.piggybackSummary).toBe('Kael drew on the guard.')
  })

  it('leaves the piggyback summary (Q3) absent when the block never parsed', async () => {
    seedOpenStory({
      entries: [
        entry(1, 'ai_reply', 'Steel sings.', meta()),
        entry(2, 'user_action', 'I press the attack.', meta()),
      ],
    })

    await runRetrievalPhase()

    expect(lastParams().query.piggybackSummary).toBeNull()
  })

  it("carries the last narrative entry's emitted queries through to Q4", async () => {
    seedOpenStory({
      entries: [
        entry(1, 'ai_reply', 'Steel sings.', meta({ retrievalQueries: ['House Eldrin sigil'] })),
        entry(2, 'user_action', 'I press on.', meta()),
      ],
    })

    await runRetrievalPhase()

    expect(lastParams().query.emittedQueries).toEqual(['House Eldrin sigil'])
  })

  // Read from the same row Q3 reads (retrieval.md → Q4 Storage). An absent field is the
  // pre-Q4 shape, and any turn whose classifier emitted none.
  it('passes an empty emission when the last narrative entry carried none', async () => {
    seedOpenStory({
      entries: [
        entry(1, 'ai_reply', 'Steel sings.', meta({ summary: 'Kael drew.' })),
        entry(2, 'user_action', 'I press on.', meta()),
      ],
    })

    await runRetrievalPhase()

    expect(lastParams().query.emittedQueries).toEqual([])
  })

  it('leaves the Q2 era line absent — nothing writes branch_era_flips yet', async () => {
    seedOpenStory()

    await runRetrievalPhase()

    expect(lastParams().query.eraName).toBeNull()
  })

  it('scans the composed prompt buffer for Layer-A suppression, not the whole branch', async () => {
    seedOpenStory({
      settings: { partialChapterBuffer: 2, protectedBuffer: 0 },
      entries: [
        entry(1, 'opening', 'ancient-prose', meta()),
        entry(2, 'ai_reply', 'older-prose', meta()),
        entry(3, 'ai_reply', 'recent-prose', meta()),
        entry(4, 'user_action', 'newest-prose', meta()),
      ],
    })

    await runRetrievalPhase()

    const { recentProse } = lastParams()
    expect(recentProse).toContain('recent-prose')
    expect(recentProse).toContain('newest-prose')
    // Positive control on the window: prose that slid out of the buffer must
    // not suppress a staged namesake forever.
    expect(recentProse).not.toContain('older-prose')
    expect(recentProse).not.toContain('ancient-prose')
  })

  it('scans this turn\u2019s action and the entry standing before it', async () => {
    seedOpenStory({
      entries: [
        entry(1, 'opening', 'The keep stands.', meta()),
        entry(2, 'ai_reply', 'The Veilstone hummed.', meta()),
        entry(3, 'user_action', 'I draw the blade.', meta()),
      ],
    })

    await runRetrievalPhase()

    const { scanText } = lastParams()
    expect(scanText).toContain('I draw the blade.')
    expect(scanText).toContain('The Veilstone hummed.')
    // scanEntries defaults to one, so the opening stays out.
    expect(scanText).not.toContain('The keep stands.')
  })

  it('carries the action once, not twice', async () => {
    seedOpenStory({
      entries: [
        entry(1, 'ai_reply', 'The Veilstone hummed.', meta()),
        entry(2, 'user_action', 'I draw the blade.', meta()),
      ],
    })

    await runRetrievalPhase()

    expect(lastParams().scanText.split('I draw the blade.')).toHaveLength(2)
  })

  // Why the surface has its own read: protectedBuffer 0 with a one-entry partial
  // window would silently hand it less prose than the story asked for.
  it('reaches scanEntries deep regardless of the prompt-buffer knobs', async () => {
    seedOpenStory({
      settings: {
        partialChapterBuffer: 1,
        protectedBuffer: 0,
        keywordRetrieval: {
          mode: 'boost',
          budgetShare: 0.5,
          scanEntries: 3,
          cascade: false,
          cascadeMaxDepth: 2,
        },
      },
      entries: [
        entry(1, 'opening', 'ancient-prose', meta()),
        entry(2, 'ai_reply', 'older-prose', meta()),
        entry(3, 'ai_reply', 'recent-prose', meta()),
        entry(4, 'user_action', 'newest-prose', meta()),
      ],
    })

    await runRetrievalPhase()

    const { scanText, recentProse } = lastParams()
    expect(scanText).toContain('older-prose')
    expect(scanText).toContain('recent-prose')
    expect(scanText).toContain('newest-prose')
    // Positive control: the buffer is narrower here, so the above pins the dedicated read.
    expect(recentProse).not.toContain('older-prose')
  })

  // entriesStore holds the reader's window, which grows and shrinks with scroll
  // position — sourcing the buffer from it makes the prompt a function of where
  // the reader happened to be looking.
  it('composes the prompt buffer from the database, not the reader window', async () => {
    seedOpenStory({
      settings: { fullChapterInBuffer: true, protectedBuffer: 0 },
      entries: [entry(11, 'ai_reply', 'in-window-prose', meta())],
    })
    // Only in the database: the older entry a scroll-up would have to load
    // before the store could see it.
    await seedDbEntries([entry(10, 'ai_reply', 'beyond-window-prose', meta())])

    await runRetrievalPhase()

    expect(lastParams().recentProse).toContain('beyond-window-prose')
  })

  // The suggestion block names entities the story has not told yet. Left in the
  // haystack, a staged entity named by a suggestion suppresses itself from the
  // pool on the turn it is introduced — the collision the rule exists to stop,
  // arriving through the mechanism meant to stop it.
  it('keeps a suggestions block out of the Layer-A haystack', async () => {
    seedOpenStory({
      entries: [
        entry(
          1,
          'ai_reply',
          'The hall is cold.\n<suggestions><item category="cat1">Ask Kara Vex for help</item></suggestions>',
          meta(),
        ),
      ],
    })

    await runRetrievalPhase()

    const { recentProse } = lastParams()
    expect(recentProse).toContain('The hall is cold.')
    expect(recentProse).not.toContain('Kara Vex')
  })
})

describe('retrieval phase — probe capture', () => {
  it('captures the pass the turn ran, keyed to the entry that drove it', async () => {
    const { sqlite, runInTransaction } = await probeDb()
    setAppGate(true)
    seedProbeStory({
      probe_mode_active: true,
      retrievalBudgets: { entities: 11, lore: 22, happenings: 33, threads: 44, chapters: 55 },
    })
    runRetrievalMock.mockResolvedValue(retrievalSuccess({ queries: queryStack() }))

    await runRetrievalPhase(undefined, runInTransaction)

    const rows = captureRows(sqlite)
    expect(rows).toHaveLength(1)
    expect(rows[0]).toMatchObject({
      branch_id: 'b1',
      // The tail, not the head: the capture is keyed to the row the pass ran
      // against.
      target_entry_id: 'entry_2',
      capture_mode: 'light',
      embedding_model_id: 'Xenova/all-MiniLM-L6-v2',
      failure_reason: null,
    })
    const payload = payloadOf(rows[0])
    expect(payload.queries.map((q) => q.text)).toEqual([...QUERY_TEXTS])
    expect(payload.params.ranker).toEqual(RANKER_DEFAULTS)
    // Distinct per type, so a snapshot sourced from the code defaults cannot
    // agree with this.
    expect(payload.params.retrievalBudgets).toEqual({
      entities: 11,
      lore: 22,
      happenings: 33,
      threads: 44,
      chapters: 55,
    })
    expect(payload).toMatchObject({
      failure_reason: null,
      failure_stage: null,
      failure_detail: null,
    })
  })

  // The scan surface is defined independently of the queries, so a kw_boost_value
  // has no readable cause in the capture unless the text itself is carried.
  it('captures the scan surface the pass matched keywords against', async () => {
    const { sqlite, runInTransaction } = await probeDb()
    setAppGate(true)
    seedProbeStory({ probe_mode_active: true })
    runRetrievalMock.mockResolvedValue(retrievalSuccess({ queries: queryStack() }))

    await runRetrievalPhase(undefined, runInTransaction)

    const payload = payloadOf(captureRows(sqlite)[0])
    expect(payload.prompt_buffer_tokens).toBe(9)
    expect(payload.scan_text).toContain('I draw the blade.')
    expect(payload.scan_text).toContain('The keep stands.')
    // Sourced from the pass, not re-derived from the queries beside it.
    expect(payload.queries.map((q) => q.text)).not.toContain(payload.scan_text)
  })

  it('captures a failed pass with its reason, stage and detail, and the queries it reached', async () => {
    const { sqlite, runInTransaction } = await probeDb()
    setAppGate(true)
    seedProbeStory({ probe_mode_active: true })
    runRetrievalMock.mockResolvedValue(
      retrievalFailure(
        { reason: 'call', detail: 'provider unreachable', staleCount: null },
        { stage: 'query_embed', queries: queryStack() },
      ),
    )

    const { result } = await runRetrievalPhase(undefined, runInTransaction)

    expect(result).toMatchObject({ status: 'failed' })
    const rows = captureRows(sqlite)
    expect(rows).toHaveLength(1)
    expect(rows[0].failure_reason).toBe('call')
    const payload = payloadOf(rows[0])
    expect(payload).toMatchObject({
      failure_reason: 'call',
      failure_stage: 'query_embed',
      failure_detail: 'provider unreachable',
    })
    // probe.md → Failed captures: the reached query text is the evidence a
    // failed capture exists to carry.
    expect(payload.queries.map((q) => q.text)).toEqual([...QUERY_TEXTS])
  })

  // Every field unlike the case above, so none can be a fixed value: `call` belongs to an expiry.
  it('captures an init failure inside the bound as init, at the stage and detail it came with', async () => {
    const { sqlite, runInTransaction } = await probeDb()
    setAppGate(true)
    seedProbeStory({ probe_mode_active: true })
    runRetrievalMock.mockResolvedValue(
      retrievalFailure(
        { reason: 'init', detail: 'session never came up', staleCount: 7 },
        { stage: 'sync' },
      ),
    )

    await runRetrievalPhase(undefined, runInTransaction)

    const rows = captureRows(sqlite)
    expect(rows).toHaveLength(1)
    expect(payloadOf(rows[0])).toMatchObject({
      failure_reason: 'init',
      failure_stage: 'sync',
      failure_detail: 'session never came up',
    })
  })

  // The run keeps the arm's own reason with the timeout's detail; the capture reads `call`.
  it('captures an init failure the expired bound came back on as call, the run keeping init', async () => {
    const { sqlite, runInTransaction } = await probeDb()
    setAppGate(true)
    seedProbeStory({ probe_mode_active: true })
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    runRetrievalMock.mockImplementation(async () => {
      vi.advanceTimersByTime(300_000)
      return retrievalFailure(
        { reason: 'init', detail: 'session lost', staleCount: null },
        { stage: 'query_embed', queries: queryStack() },
      )
    })

    const { result } = await runRetrievalPhase(undefined, runInTransaction)

    expect(result).toMatchObject({
      status: 'failed',
      error: { kind: 'embedder', reason: 'init', detail: 'embed timed out after 300000ms' },
    })
    const payload = payloadOf(captureRows(sqlite)[0])
    expect(payload).toMatchObject({
      failure_reason: 'call',
      failure_stage: 'query_embed',
      failure_detail: 'embed timed out after 300000ms',
    })
    expect(payload.queries.map((q) => q.text)).toEqual([...QUERY_TEXTS])
  })

  // Both arms an expired bound can come back on are its timeout, in the capture as in the result.
  const failedArm = (partial: RetrievalPartial): RetrievalOutcome =>
    retrievalFailure({ reason: 'call', detail: 'aborted', staleCount: null }, partial)
  const cancelledArm = (partial: RetrievalPartial): RetrievalOutcome => ({
    ok: false,
    cancelled: true,
    partial,
  })
  const atSync = () => retrievalPartial({ stage: 'sync' })
  const atQueryEmbed = () => retrievalPartial({ stage: 'query_embed', queries: queryStack() })
  it.each([
    ['the failure arm', 'sync', ['', '', ''], () => failedArm(atSync())],
    ['the failure arm', 'query_embed', [...QUERY_TEXTS], () => failedArm(atQueryEmbed())],
    ['the cancelled arm', 'sync', ['', '', ''], () => cancelledArm(atSync())],
    ['the cancelled arm', 'query_embed', [...QUERY_TEXTS], () => cancelledArm(atQueryEmbed())],
  ])('captures a timeout from %s at %s as a call failure', async (_arm, stage, texts, outcome) => {
    const { sqlite, runInTransaction } = await probeDb()
    setAppGate(true)
    seedProbeStory({ probe_mode_active: true })
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    runRetrievalMock.mockImplementation(async () => {
      vi.advanceTimersByTime(300_000)
      return outcome()
    })

    const { result } = await runRetrievalPhase(undefined, runInTransaction)

    expect(result).toMatchObject({
      status: 'failed',
      error: { kind: 'embedder', reason: 'call', detail: 'embed timed out after 300000ms' },
    })
    const rows = captureRows(sqlite)
    expect(rows).toHaveLength(1)
    expect(rows[0].failure_reason).toBe('call')
    const payload = payloadOf(rows[0])
    expect(payload).toMatchObject({
      failure_reason: 'call',
      failure_stage: stage,
      failure_detail: 'embed timed out after 300000ms',
    })
    expect(payload.queries.map((q) => q.text)).toEqual(texts)
  })

  // Only the capture turns every expiry into `call`; the log says what the run fails with.
  it.each<[string, () => RetrievalOutcome, { reason: string; staleCount: number | null }]>([
    [
      'the failure arm',
      () => retrievalFailure({ reason: 'init', detail: 'session lost', staleCount: 4 }, atSync()),
      { reason: 'init', staleCount: 4 },
    ],
    ['the cancelled arm', () => cancelledArm(atSync()), { reason: 'call', staleCount: null }],
  ])(
    "logs a timeout from %s with the run's own reason and count",
    async (_arm, outcome, logged) => {
      seedOpenStory()
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
      runRetrievalMock.mockImplementation(async () => {
        vi.advanceTimersByTime(300_000)
        return outcome()
      })

      const { result, log } = await runRetrievalPhase()

      expect(result).toMatchObject({ status: 'failed', error: logged })
      expect(log.warn.mock.calls).toEqual([['retrieval.embed_failed', logged]])
    },
  )

  // A stop is no fault (probe.md → Failed captures), whichever signal reported it.
  it('captures nothing for a pass that came back cancelled inside the bound', async () => {
    const { sqlite, runInTransaction } = await probeDb()
    setAppGate(true)
    seedProbeStory({ probe_mode_active: true })
    runRetrievalMock.mockResolvedValue({
      ok: false,
      cancelled: true,
      partial: retrievalPartial({ stage: 'query_embed', queries: queryStack() }),
    })

    const { result } = await runRetrievalPhase(undefined, runInTransaction)

    expect(result).toEqual({ status: 'aborted' })
    expect(captureRows(sqlite)).toEqual([])
  })

  // The chain printed beside `# Current location` comes from the same store rows as the views.
  it("prices the current location's chain off the branch's store entities", async () => {
    const { sqlite, runInTransaction } = await probeDb()
    setAppGate(true)
    const place = (id: string, name: string, parent: string | null): Entity => ({
      ...entity(id, 'location', name),
      state: { parent_location_id: parent },
    })
    seedOpenStory({
      settings: { probe_mode_active: true },
      entries: [
        entry(1, 'opening', 'The tavern roars.', meta({ currentLocationId: 'loc_anchor' })),
        entry(2, 'user_action', 'I draw the blade.', meta()),
      ],
      entities: [
        place('loc_eldra', 'Eldra', null),
        place('loc_vellis', 'Port Vellis', 'loc_eldra'),
        place('loc_anchor', 'The Rusty Anchor', 'loc_vellis'),
      ],
    })
    // The pass's own floor, over the rows and scene the phase hands it.
    runRetrievalMock.mockImplementation(async (_deps, params) =>
      retrievalSuccess({
        queries: queryStack(),
        floor: buildStructuralFloor({
          entities: params.storeEntities,
          storeEntities: params.storeEntities,
          lore: [],
          threads: [],
          sceneEntityIds: params.sceneEntityIds,
          currentLocationId: params.currentLocationId,
          disabledPlaceIds: new Set(),
        }),
      }),
    )

    await runRetrievalPhase(undefined, runInTransaction)

    expect(payloadOf(captureRows(sqlite)[0]).structural_floor).toEqual([
      {
        target_kind: 'entity',
        target_id: 'loc_anchor',
        display_name: 'The Rusty Anchor',
        source: 'current_location',
        tokens: countTokens('The Rusty Anchor — in Port Vellis › Eldra'),
      },
    ])
  })

  it('writes nothing when the story gate is off', async () => {
    const { sqlite, runInTransaction } = await probeDb()
    setAppGate(true)
    seedProbeStory({ probe_mode_active: false })

    const { result } = await runRetrievalPhase(undefined, runInTransaction)

    // Anchored on the result: an empty table also describes a pass that never
    // reached the capture at all.
    expect(result).toEqual({ status: 'completed' })
    expect(captureRows(sqlite)).toEqual([])
  })

  // probe.md → Scope: the effective gate, which a dev build forces on with the stored switch off.
  it('captures under the effective gate while the stored switch is off', async () => {
    const { sqlite, runInTransaction } = await probeDb()
    await hydrateAppSettings(async () => ({
      ...APP_SETTINGS_DEFAULTS,
      diagnostics: { enabled: false, debug_level_enabled: false },
    }))
    setAppGate(true)
    seedProbeStory({ probe_mode_active: true })

    const { result } = await runRetrievalPhase(undefined, runInTransaction)

    expect(result).toEqual({ status: 'completed' })
    expect(appSettingsStore.getAppSettings().diagnostics.enabled).toBe(false)
    expect(captureRows(sqlite)).toHaveLength(1)
  })

  it('writes nothing while the effective gate is off, the stored switch on', async () => {
    const { sqlite, runInTransaction } = await probeDb()
    await hydrateAppSettings(async () => ({
      ...APP_SETTINGS_DEFAULTS,
      diagnostics: { enabled: true, debug_level_enabled: false },
    }))
    setAppGate(false)
    seedProbeStory({ probe_mode_active: true })

    const { result } = await runRetrievalPhase(undefined, runInTransaction)

    expect(result).toEqual({ status: 'completed' })
    expect(appSettingsStore.getAppSettings().diagnostics.enabled).toBe(true)
    expect(captureRows(sqlite)).toEqual([])
  })

  // Flipped mid-pass, not between passes: the embed is bounded at 300s, so a
  // user has a real window to toggle diagnostics while one is in flight, and a
  // gate resolved anywhere above the capture agrees with the value the pass
  // started under.
  it('honors an app gate switched off while the pass was in flight', async () => {
    const { sqlite, runInTransaction } = await probeDb()
    setAppGate(true)
    seedProbeStory({ probe_mode_active: true })
    runRetrievalMock.mockImplementation(async () => {
      setAppGate(false)
      return OK_OUTCOME
    })

    const { result } = await runRetrievalPhase(undefined, runInTransaction)

    expect(result).toEqual({ status: 'completed' })
    expect(captureRows(sqlite)).toEqual([])
  })

  it('honors an app gate switched on while the pass was in flight', async () => {
    const { sqlite, runInTransaction } = await probeDb()
    seedProbeStory({ probe_mode_active: true })
    runRetrievalMock.mockImplementation(async () => {
      setAppGate(true)
      return OK_OUTCOME
    })

    await runRetrievalPhase(undefined, runInTransaction)

    expect(captureRows(sqlite)).toHaveLength(1)
  })

  // The story gate is the pass-start snapshot; only the app gate is read live.
  it('keeps the story gate the pass started under when the story is switched off mid-pass', async () => {
    const { sqlite, runInTransaction } = await probeDb()
    setAppGate(true)
    seedProbeStory({ probe_mode_active: true })
    runRetrievalMock.mockImplementation(async () => {
      const open = currentStoryStore.getCurrentStory()
      if (!open) throw new Error('seedProbeStory must run first')
      currentStoryStore.set({ ...open, settings: { ...open.settings, probe_mode_active: false } })
      return OK_OUTCOME
    })

    await runRetrievalPhase(undefined, runInTransaction)

    expect(captureRows(sqlite)).toHaveLength(1)
  })

  it('skips the capture, saying so, when the branch carries no entry to key it to', async () => {
    const { sqlite, runInTransaction } = await probeDb()
    setAppGate(true)
    seedOpenStory({ settings: { probe_mode_active: true }, entries: [] })

    const { result, log } = await runRetrievalPhase(undefined, runInTransaction)

    expect(result).toEqual({ status: 'completed' })
    expect(captureRows(sqlite)).toEqual([])
    expect(log.debug).toHaveBeenCalledWith('retrieval.capture_skipped', {
      reason: 'branch has no entries',
    })
  })

  it('spends an armed deep capture on one pass and reverts to light', async () => {
    const { sqlite, runInTransaction } = await probeDb()
    setAppGate(true)
    seedProbeStory({ probe_mode_active: true })
    armDeepCapture()

    await runRetrievalPhase(undefined, runInTransaction)
    await runRetrievalPhase(undefined, runInTransaction)

    expect(captureRows(sqlite).map((r) => r.capture_mode)).toEqual(['deep', 'light'])
  })

  // Arming is one screen away from the toggles, so a gated turn burning the arm
  // reads as "I armed it and got a light capture".
  it('keeps an armed deep capture over a turn the gates swallowed', async () => {
    const { sqlite, runInTransaction } = await probeDb()
    setAppGate(true)
    const settings = seedProbeStory({ probe_mode_active: false })
    armDeepCapture()

    await runRetrievalPhase(undefined, runInTransaction)
    currentStoryStore.set({
      storyId: 's1',
      branchId: 'b1',
      definition,
      settings: { ...settings, probe_mode_active: true },
    })
    await runRetrievalPhase(undefined, runInTransaction)

    expect(captureRows(sqlite).map((r) => r.capture_mode)).toEqual(['deep'])
  })

  // Same symptom as the gated turn above, from the other direction: the write is
  // attempted and fails, so the arm must survive rather than downgrade the next
  // turn to light.
  it('keeps an armed deep capture over a write that failed', async () => {
    const { sqlite, runInTransaction } = await probeDb()
    setAppGate(true)
    seedProbeStory({ probe_mode_active: true })
    armDeepCapture()

    const failing = vi.fn().mockRejectedValue(new Error('disk full'))
    await runRetrievalPhase(undefined, failing)
    expect(captureRows(sqlite)).toHaveLength(0)

    await runRetrievalPhase(undefined, runInTransaction)

    expect(captureRows(sqlite).map((r) => r.capture_mode)).toEqual(['deep'])
  })

  it('captures nothing for a turn a cancel reached before the outcome landed', async () => {
    const { sqlite, runInTransaction } = await probeDb()
    setAppGate(true)
    seedProbeStory({ probe_mode_active: true })
    const controller = new AbortController()
    runRetrievalMock.mockImplementation(async () => {
      controller.abort()
      return OK_OUTCOME
    })

    const { result } = await runRetrievalPhase(controller.signal, runInTransaction)

    expect(result).toEqual({ status: 'aborted' })
    expect(captureRows(sqlite)).toEqual([])
  })
})

describe('retrieval phase — failure captures before the pass', () => {
  const RETURNED: {
    name: string
    seed: () => Promise<void>
    detail: string
    modelId: string | null
  }[] = [
    {
      name: 'an unconfigured embedder, its model id empty',
      seed: async () => {
        seedProbeStory({ probe_mode_active: true, embedding_model_id: '' })
      },
      detail: 'embedder not configured: no-model',
      modelId: null,
    },
    {
      name: 'a provider the settings no longer hold',
      seed: () => seedProbeProviderStory([]),
      detail: 'embedder not configured: provider prov-1 not found',
      modelId: 'text-embedding-3-small',
    },
    {
      name: 'a dimension probe that fails inside the bound',
      seed: async () => {
        await seedProbeProviderStory([UNPROBED_PROVIDER])
        configureRunTimeEmbeddingProbe(async () => ({
          ok: false,
          kind: 'call',
          message: 'HTTP 503',
        }))
      },
      detail: 'embedder dim probe failed for model text-embedding-3-small: HTTP 503',
      modelId: 'text-embedding-3-small',
    },
    {
      name: "a served dimension none of the story's vectors are stored at",
      seed: async () => {
        await seedProbeProviderStory([CACHED_PROVIDER])
        storyVectorDimsMock.mockResolvedValue([1536])
      },
      detail:
        "the story's vectors for text-embedding-3-small are stored at dim 1536, but its provider serves dim 768; re-index the story",
      modelId: 'text-embedding-3-small',
    },
  ]

  it.each(RETURNED)(
    'captures $name at resolve as init and returns it unchanged',
    async ({ seed, detail, modelId }) => {
      const { sqlite, runInTransaction } = await probeDb()
      setAppGate(true)
      await seed()

      const { result, log } = await runRetrievalPhase(undefined, runInTransaction)

      expect(result).toEqual(embedderFailure('init', detail))
      const { row, payload } = onlyCapture(sqlite)
      expect(row).toMatchObject({
        target_entry_id: 'entry_2',
        failure_reason: 'init',
        embedding_model_id: modelId,
      })
      expect(payload).toMatchObject({
        failure_reason: 'init',
        failure_stage: 'resolve',
        failure_detail: detail,
        embedding_model_id: modelId,
        prompt_buffer_tokens: 0,
        scan_text: '',
      })
      expectNothingRanked(payload)
      expect(log.warn).not.toHaveBeenCalled()
      expect(runRetrievalMock).not.toHaveBeenCalled()
    },
  )

  type Listing = Awaited<ReturnType<typeof listInstalledLocal>>
  const CONFIG_REASONS: {
    reason: string
    settings: Partial<StorySettings>
    listing?: Listing
  }[] = [
    { reason: 'no-model', settings: { embedding_model_id: '' } },
    {
      reason: 'no-provider',
      settings: { embeddingBackend: 'provider', embedding_provider_id: undefined },
    },
    {
      reason: 'missing-local-integration',
      settings: { embedding_model_id: 'acme/curated-without-row' },
      listing: [installedModel('acme/curated-without-row', { source: 'catalog' })],
    },
    { reason: 'model-not-installed', settings: {}, listing: [] },
    {
      reason: 'model-files-missing',
      settings: {},
      listing: [installedModel('Xenova/all-MiniLM-L6-v2', { missingFiles: ['onnx/model.onnx'] })],
    },
  ]

  it.each(CONFIG_REASONS)(
    'captures a config that fails as $reason at resolve as init, naming the reason',
    async ({ reason, settings, listing }) => {
      const { sqlite, runInTransaction } = await probeDb()
      setAppGate(true)
      seedProbeStory({ probe_mode_active: true, ...settings })
      if (listing !== undefined) vi.mocked(listInstalledLocal).mockResolvedValueOnce(listing)

      const { result } = await runRetrievalPhase(undefined, runInTransaction)

      const detail = `embedder not configured: ${reason}`
      expect(result).toEqual(embedderFailure('init', detail))
      expect(onlyCapture(sqlite).payload).toMatchObject({
        failure_reason: 'init',
        failure_stage: 'resolve',
        failure_detail: detail,
      })
    },
  )

  // The reason never comes off the error's class: a missing desktop bridge is still unexpected.
  it.each([
    { name: 'a plain Error', error: new Error('listing failed') },
    { name: 'an EmbedderInitError', error: new EmbedderInitError('no desktop bridge') },
  ])(
    'captures a listing that rejects with $name as unexpected at resolve, and rethrows it',
    async ({ error }) => {
      const { sqlite, runInTransaction } = await probeDb()
      setAppGate(true)
      seedProbeStory({ probe_mode_active: true })
      vi.mocked(listInstalledLocal).mockRejectedValueOnce(error)
      const log = spyLogger()

      await expect(runRetrievalPhase(undefined, runInTransaction, undefined, log)).rejects.toBe(
        error,
      )

      const { row, payload } = onlyCapture(sqlite)
      expect(row.failure_reason).toBe('unexpected')
      expect(payload).toMatchObject({
        failure_reason: 'unexpected',
        failure_stage: 'resolve',
        failure_detail: error.message,
        embedding_model_id: 'Xenova/all-MiniLM-L6-v2',
      })
      expectNothingRanked(payload)
      expect(log.warn).toHaveBeenCalledWith('retrieval.unexpected_failed', {
        stage: 'resolve',
        detail: error.message,
      })
      expect(runRetrievalMock).not.toHaveBeenCalled()
    },
  )

  it("captures a provider story's stored-dims read that rejects as unexpected at resolve, and rethrows it", async () => {
    const { sqlite, runInTransaction } = await probeDb()
    setAppGate(true)
    await seedProbeProviderStory([CACHED_PROVIDER])
    const error = new Error('vec table listing failed')
    storyVectorDimsMock.mockRejectedValueOnce(error)

    await expect(runRetrievalPhase(undefined, runInTransaction)).rejects.toBe(error)

    expect(onlyCapture(sqlite).payload).toMatchObject({
      failure_reason: 'unexpected',
      failure_stage: 'resolve',
      failure_detail: 'vec table listing failed',
      embedding_model_id: 'text-embedding-3-small',
    })
    expect(runRetrievalMock).not.toHaveBeenCalled()
  })

  // A cancel writes nothing, both gates on.
  it('writes nothing for a cancel during the listing', async () => {
    const { sqlite, runInTransaction } = await probeDb()
    setAppGate(true)
    seedProbeStory({ probe_mode_active: true })
    const controller = new AbortController()
    vi.mocked(listInstalledLocal).mockImplementationOnce(async () => {
      controller.abort()
      return [installedModel('Xenova/all-MiniLM-L6-v2')]
    })

    const { result, log } = await runRetrievalPhase(controller.signal, runInTransaction)

    expect(result).toEqual({ status: 'aborted' })
    expect(captureRows(sqlite)).toEqual([])
    expect(log.warn).not.toHaveBeenCalled()
    expect(runRetrievalMock).not.toHaveBeenCalled()
  })

  it('writes nothing for a cancel during a listing that then rejects', async () => {
    const { sqlite, runInTransaction } = await probeDb()
    setAppGate(true)
    seedProbeStory({ probe_mode_active: true })
    const controller = new AbortController()
    vi.mocked(listInstalledLocal).mockImplementationOnce(async () => {
      controller.abort()
      throw new EmbedderInitError('listing failed')
    })

    const { result, log } = await runRetrievalPhase(controller.signal, runInTransaction)

    expect(result).toEqual({ status: 'aborted' })
    expect(captureRows(sqlite)).toEqual([])
    expect(log.warn).not.toHaveBeenCalled()
  })

  it('writes nothing for a cancel during the dimension probe', async () => {
    const { sqlite, runInTransaction } = await probeDb()
    setAppGate(true)
    await seedProbeProviderStory([UNPROBED_PROVIDER])
    const controller = new AbortController()
    configureRunTimeEmbeddingProbe(async () => {
      controller.abort()
      return { ok: false, kind: 'call', message: 'This operation was aborted' }
    })

    const { result } = await runRetrievalPhase(controller.signal, runInTransaction)

    expect(result).toEqual({ status: 'aborted' })
    expect(captureRows(sqlite)).toEqual([])
  })

  it('writes nothing for a cancel that lands after the bound expired', async () => {
    const { sqlite, runInTransaction } = await probeDb()
    setAppGate(true)
    seedProbeStory({ probe_mode_active: true })
    const controller = new AbortController()
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    vi.mocked(listInstalledLocal).mockImplementationOnce(async () => {
      vi.advanceTimersByTime(300_000)
      controller.abort()
      return [installedModel('Xenova/all-MiniLM-L6-v2')]
    })

    const { result } = await runRetrievalPhase(controller.signal, runInTransaction)

    expect(result).toEqual({ status: 'aborted' })
    expect(captureRows(sqlite)).toEqual([])
  })

  it('writes nothing and starts no pass for a cancel during a pre-read inside the bound', async () => {
    const { sqlite, runInTransaction } = await probeDb()
    setAppGate(true)
    seedProbeStory({ probe_mode_active: true })
    const controller = new AbortController()
    readScanEntriesMock.mockImplementationOnce(async () => {
      controller.abort()
      return []
    })

    const { result } = await runRetrievalPhase(controller.signal, runInTransaction)

    expect(result).toEqual({ status: 'aborted' })
    expect(captureRows(sqlite)).toEqual([])
    expect(runRetrievalMock).not.toHaveBeenCalled()
  })

  it('writes nothing and starts no pass for a cancel during a pre-read, the bound expired too', async () => {
    const { sqlite, runInTransaction } = await probeDb()
    setAppGate(true)
    seedProbeStory({ probe_mode_active: true })
    const controller = new AbortController()
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    readScanEntriesMock.mockImplementationOnce(async () => {
      vi.advanceTimersByTime(300_000)
      controller.abort()
      return []
    })

    const { result } = await runRetrievalPhase(controller.signal, runInTransaction)

    expect(result).toEqual({ status: 'aborted' })
    expect(captureRows(sqlite)).toEqual([])
    expect(runRetrievalMock).not.toHaveBeenCalled()
  })

  // Only the probe and the pass take the bound, so an expiry elsewhere before the pass lets its
  // step finish; the phase reads the bound once the resolve settles and again before the pass.
  it('captures a bound that expires during the probe as a call at resolve, returning the init failure', async () => {
    const { sqlite, runInTransaction } = await probeDb()
    setAppGate(true)
    await seedProbeProviderStory([UNPROBED_PROVIDER])
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    configureRunTimeEmbeddingProbe(async (_provider, _modelId, signal) => {
      vi.advanceTimersByTime(300_000)
      return { ok: false, kind: 'call', message: signal.aborted ? 'bounded' : 'unbounded' }
    })

    const { result, log } = await runRetrievalPhase(undefined, runInTransaction)

    expect(result).toEqual(
      embedderFailure(
        'init',
        'embedder dim probe failed for model text-embedding-3-small: bounded',
      ),
    )
    const { row, payload } = onlyCapture(sqlite)
    expect(row.failure_reason).toBe('call')
    expect(payload).toMatchObject({
      failure_reason: 'call',
      failure_stage: 'resolve',
      failure_detail: TIMED_OUT_DETAIL,
    })
    expect(runRetrievalMock).not.toHaveBeenCalled()
    // A failure the resolve itself returned goes back unlogged.
    expect(log.warn).not.toHaveBeenCalledWith('retrieval.embed_failed', expect.anything())
  })

  it('captures a bound that expires during a listing that then succeeds as a call at resolve', async () => {
    const { sqlite, runInTransaction } = await probeDb()
    setAppGate(true)
    seedProbeStory({ probe_mode_active: true })
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    vi.mocked(listInstalledLocal).mockImplementationOnce(async () => {
      vi.advanceTimersByTime(300_000)
      return [installedModel('Xenova/all-MiniLM-L6-v2')]
    })

    const { result, log } = await runRetrievalPhase(undefined, runInTransaction)

    expect(result).toEqual(embedderFailure('call', TIMED_OUT_DETAIL))
    expect(log.warn).toHaveBeenCalledWith('retrieval.embed_failed', {
      reason: 'call',
      staleCount: null,
    })
    expect(onlyCapture(sqlite).payload).toMatchObject({
      failure_reason: 'call',
      failure_stage: 'resolve',
      failure_detail: TIMED_OUT_DETAIL,
      embedding_model_id: 'Xenova/all-MiniLM-L6-v2',
    })
    expect(runRetrievalMock).not.toHaveBeenCalled()
  })

  it('captures a bound that expires during a stored-dims read that then succeeds as a call at resolve', async () => {
    const { sqlite, runInTransaction } = await probeDb()
    setAppGate(true)
    await seedProbeProviderStory([CACHED_PROVIDER])
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    storyVectorDimsMock.mockImplementationOnce(async () => {
      vi.advanceTimersByTime(300_000)
      return [768]
    })

    const { result, log } = await runRetrievalPhase(undefined, runInTransaction)

    expect(result).toEqual(embedderFailure('call', TIMED_OUT_DETAIL))
    expect(log.warn).toHaveBeenCalledWith('retrieval.embed_failed', {
      reason: 'call',
      staleCount: null,
    })
    expect(onlyCapture(sqlite).payload).toMatchObject({
      failure_reason: 'call',
      failure_stage: 'resolve',
      failure_detail: TIMED_OUT_DETAIL,
    })
    expect(runRetrievalMock).not.toHaveBeenCalled()
  })

  it('captures a bound that expires during a pre-read that then succeeds as a call at pre_read', async () => {
    const { sqlite, runInTransaction } = await probeDb()
    setAppGate(true)
    seedProbeStory({ probe_mode_active: true })
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    readScanEntriesMock.mockImplementationOnce(async () => {
      vi.advanceTimersByTime(300_000)
      return []
    })

    const { result, log } = await runRetrievalPhase(undefined, runInTransaction)

    expect(result).toEqual(embedderFailure('call', TIMED_OUT_DETAIL))
    expect(log.warn).toHaveBeenCalledWith('retrieval.embed_failed', {
      reason: 'call',
      staleCount: null,
    })
    const { payload } = onlyCapture(sqlite)
    expect(payload).toMatchObject({
      failure_reason: 'call',
      failure_stage: 'pre_read',
      failure_detail: TIMED_OUT_DETAIL,
    })
    // Read before the expiry was found, so the capture keeps them.
    expect(payload.prompt_buffer_tokens).toBe(9)
    expect(payload.scan_text).toBe('I draw the blade.')
    expect(runRetrievalMock).not.toHaveBeenCalled()
  })

  // Read before the resolve, so a failure at any stage still names its turn.
  it("names the turn's action, entry, chapter and keyword settings on a capture failed at resolve", async () => {
    const { sqlite, runInTransaction } = await probeDb()
    setAppGate(true)
    const action =
      'I climb the broken stair to the bell tower, counting every step aloud so the guard below hears me coming and thinks twice about following me up.'
    const keywordRetrieval: StorySettings['keywordRetrieval'] = {
      mode: 'inject',
      budgetShare: 0.25,
      scanEntries: 3,
      cascade: true,
      cascadeMaxDepth: 4,
    }
    seedOpenStory({
      settings: { probe_mode_active: true, embedding_model_id: '', keywordRetrieval },
      entries: [
        entry(1, 'opening', 'The keep stands.', meta()),
        entry(7, 'user_action', action, meta()),
      ],
    })
    chaptersStore.hydrate('b1', [storeChapter(1), storeChapter(2), storeChapter(3)])

    await runRetrievalPhase(undefined, runInTransaction)

    expect(action.length).toBeGreaterThan(120)
    const { payload } = onlyCapture(sqlite)
    expect(payload).toMatchObject({
      failure_stage: 'resolve',
      target_entry_id: 'entry_7',
      action_id: 'act_1',
      entry_number: 7,
      action_excerpt: action.slice(0, 120),
      chapter_number: 4,
      params: { keywordRetrieval },
    })
    expect(payload).not.toHaveProperty('chapter_id')
    expectNothingRanked(payload)
  })

  it('skips the capture of a resolve failure on a branch with no entries, saying so', async () => {
    const { sqlite, runInTransaction } = await probeDb()
    setAppGate(true)
    seedOpenStory({ settings: { probe_mode_active: true, embedding_model_id: '' }, entries: [] })

    const { result, log } = await runRetrievalPhase(undefined, runInTransaction)

    expect(result).toEqual(embedderFailure('init', 'embedder not configured: no-model'))
    expect(captureRows(sqlite)).toEqual([])
    expect(log.debug).toHaveBeenCalledWith('retrieval.capture_skipped', {
      reason: 'branch has no entries',
    })
  })

  // A failed pass can't be simulated: its vectors would be waste, and the deep request waits.
  it('captures a failed pass light and keeps the deep request for the next pass', async () => {
    const { sqlite, runInTransaction } = await probeDb()
    setAppGate(true)
    seedProbeStory({ probe_mode_active: true })
    const { lore } = retrievalSuccess({ selected: { lore: [loreWithVector('lo_1')] } }).bundles
    const bundles = { lore }
    runRetrievalMock
      .mockResolvedValueOnce(
        retrievalFailure(
          { reason: 'call', detail: 'provider unreachable', staleCount: null },
          { stage: 'rank_all', queries: queryStack(), bundles },
        ),
      )
      .mockResolvedValueOnce(retrievalSuccess({ queries: queryStack(), bundles }))
    armDeepCapture()

    await runRetrievalPhase(undefined, runInTransaction)
    expect(peekCaptureMode()).toBe('deep')
    await runRetrievalPhase(undefined, runInTransaction)

    const rows = captureRows(sqlite)
    expect(rows.map((r) => [r.capture_mode, r.failure_reason])).toEqual([
      ['light', 'call'],
      ['deep', null],
    ])
    const [failed, deep] = rows.map(payloadOf)
    expect(failed.pools.lore).toHaveLength(1)
    expect(failed.pools.lore[0]).not.toHaveProperty('vector')
    expect(deep.pools.lore[0]?.vector).toHaveLength(2)
    expect(peekCaptureMode()).toBe('light')
  })

  // The step's own throw outranks the expiry it landed after.
  it('captures a listing that rejects after the bound expired as unexpected, and rethrows it', async () => {
    const { sqlite, runInTransaction } = await probeDb()
    setAppGate(true)
    seedProbeStory({ probe_mode_active: true })
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    const error = new Error('listing failed')
    vi.mocked(listInstalledLocal).mockImplementationOnce(async () => {
      vi.advanceTimersByTime(300_000)
      throw error
    })

    await expect(runRetrievalPhase(undefined, runInTransaction)).rejects.toBe(error)

    expect(onlyCapture(sqlite).payload).toMatchObject({
      failure_reason: 'unexpected',
      failure_stage: 'resolve',
      failure_detail: 'listing failed',
    })
  })

  it('logs and captures a resolve throw with a known key redacted, rethrowing it as it was', async () => {
    const { sqlite, runInTransaction } = await probeDb()
    setAppGate(true)
    seedProbeStory({ probe_mode_active: true })
    registerProviderSecrets({ apiKey: 'sk-live-4f9a2c7e1b' })
    const error = new Error('listing failed: auth sk-live-4f9a2c7e1b rejected')
    vi.mocked(listInstalledLocal).mockRejectedValueOnce(error)
    const log = spyLogger()

    await expect(runRetrievalPhase(undefined, runInTransaction, undefined, log)).rejects.toBe(error)

    expect(error.message).toBe('listing failed: auth sk-live-4f9a2c7e1b rejected')
    expect(log.warn.mock.calls).toEqual([
      [
        'retrieval.unexpected_failed',
        { stage: 'resolve', detail: 'listing failed: auth *** rejected' },
      ],
    ])
    expect(onlyCapture(sqlite).payload.failure_detail).toBe('listing failed: auth *** rejected')
  })

  // With the probe off, the log is the only record of the stage.
  it.each([
    { gate: 'story', appGate: true, storyGate: false },
    { gate: 'app', appGate: false, storyGate: true },
  ])(
    'logs a resolve throw with the $gate gate off, writing no capture',
    async ({ appGate, storyGate }) => {
      const { sqlite, runInTransaction } = await probeDb()
      setAppGate(appGate)
      seedProbeStory({ probe_mode_active: storyGate })
      const error = new Error('listing failed')
      vi.mocked(listInstalledLocal).mockRejectedValueOnce(error)
      const log = spyLogger()

      await expect(runRetrievalPhase(undefined, runInTransaction, undefined, log)).rejects.toBe(
        error,
      )

      expect(captureRows(sqlite)).toEqual([])
      expect(log.warn).toHaveBeenCalledWith('retrieval.unexpected_failed', {
        stage: 'resolve',
        detail: 'listing failed',
      })
    },
  )

  // Never apart in the app, so only a stand-in resolve tells the config's id from the setting's.
  it.each<[string, () => void, string | null]>([
    [
      'an expiry during the resolve',
      () => {
        resolveStorySwapConfigLiveMock.mockImplementationOnce(async () => {
          vi.advanceTimersByTime(300_000)
          return RESOLVED_ELSEWHERE
        })
      },
      'resolve',
    ],
    [
      'an expiry during a pre-read',
      () => {
        resolveStorySwapConfigLiveMock.mockResolvedValueOnce(RESOLVED_ELSEWHERE)
        readScanEntriesMock.mockImplementationOnce(async () => {
          vi.advanceTimersByTime(300_000)
          return []
        })
      },
      'pre_read',
    ],
    [
      'a succeeded pass',
      () => {
        resolveStorySwapConfigLiveMock.mockResolvedValueOnce(RESOLVED_ELSEWHERE)
      },
      null,
    ],
  ])(
    'names the model the resolve came back with on the capture of %s',
    async (_name, arrange, stage) => {
      const { sqlite, runInTransaction } = await probeDb()
      setAppGate(true)
      seedProbeStory({ probe_mode_active: true })
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
      arrange()

      await runRetrievalPhase(undefined, runInTransaction)

      const { row, payload } = onlyCapture(sqlite)
      expect(payload.failure_stage).toBe(stage)
      expect(payload.embedding_model_id).toBe('acme/resolved-model')
      expect(row.embedding_model_id).toBe('acme/resolved-model')
    },
  )

  // Ends before the pass; each keeps the deep request armed, even if its capture write fails.
  const EARLY_ENDS: { end: string; stage: string; arrange: () => void }[] = [
    {
      end: 'a returned resolve failure',
      stage: 'resolve',
      arrange: () => {
        vi.mocked(listInstalledLocal).mockResolvedValueOnce([])
      },
    },
    {
      end: 'a resolve throw',
      stage: 'resolve',
      arrange: () => {
        vi.mocked(listInstalledLocal).mockRejectedValueOnce(new Error('listing failed'))
      },
    },
    {
      end: 'an expiry during the resolve',
      stage: 'resolve',
      arrange: () => {
        vi.mocked(listInstalledLocal).mockImplementationOnce(async () => {
          vi.advanceTimersByTime(300_000)
          return [installedModel('Xenova/all-MiniLM-L6-v2')]
        })
      },
    },
    {
      end: 'an expiry during a pre-read',
      stage: 'pre_read',
      arrange: () => {
        readScanEntriesMock.mockImplementationOnce(async () => {
          vi.advanceTimersByTime(300_000)
          return []
        })
      },
    },
  ]

  it.each(EARLY_ENDS)(
    'captures $end light and keeps the deep request armed',
    async ({ stage, arrange }) => {
      const { sqlite, runInTransaction } = await probeDb()
      setAppGate(true)
      seedProbeStory({ probe_mode_active: true })
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
      arrange()
      armDeepCapture()

      await runRetrievalPhase(undefined, runInTransaction).catch(() => undefined)

      const { row, payload } = onlyCapture(sqlite)
      expect(row.capture_mode).toBe('light')
      expect(payload).toMatchObject({ capture_mode: 'light', failure_stage: stage })
      expect(peekCaptureMode()).toBe('deep')
    },
  )

  it.each(EARLY_ENDS)(
    'keeps the deep request armed over $end whose capture write fails',
    async ({ arrange }) => {
      setAppGate(true)
      seedProbeStory({ probe_mode_active: true })
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
      arrange()
      armDeepCapture()
      const failing = vi.fn<DbCtx['runInTransaction']>().mockRejectedValue(new Error('disk full'))

      await runRetrievalPhase(undefined, failing).catch(() => undefined)

      expect(failing).toHaveBeenCalledTimes(1)
      expect(peekCaptureMode()).toBe('deep')
    },
  )

  it.each<[string, () => void]>([
    ['the story gate off', () => seedProbeStory({ probe_mode_active: false })],
    [
      'no entry to key it to',
      () => seedOpenStory({ settings: { probe_mode_active: true }, entries: [] }),
    ],
  ])('keeps the deep request armed over a failure skipped for %s', async (_why, seed) => {
    setAppGate(true)
    seed()
    vi.mocked(listInstalledLocal).mockResolvedValueOnce([])
    armDeepCapture()
    const write = vi.fn<DbCtx['runInTransaction']>().mockResolvedValue(undefined)

    const { result } = await runRetrievalPhase(undefined, write)

    expect(result).toEqual(embedderFailure('init', 'embedder not configured: model-not-installed'))
    expect(write).not.toHaveBeenCalled()
    expect(peekCaptureMode()).toBe('deep')
  })

  // A probe that is off has skipped nothing, so it says nothing.
  it.each([
    { gate: 'story', appGate: true, storyGate: false },
    { gate: 'app', appGate: false, storyGate: true },
  ])(
    'logs no skipped capture on a branch with no entries while the $gate gate is off',
    async ({ appGate, storyGate }) => {
      setAppGate(appGate)
      seedOpenStory({ settings: { probe_mode_active: storyGate }, entries: [] })
      vi.mocked(listInstalledLocal).mockResolvedValueOnce([])

      const { result, log } = await runRetrievalPhase()

      expect(result).toMatchObject({ status: 'failed' })
      expect(log.debug).not.toHaveBeenCalled()
    },
  )

  // A capture that fails to write never replaces what the phase was about to raise or return.
  it('rethrows the resolve throw itself when the capture write rejects too', async () => {
    setAppGate(true)
    seedProbeStory({ probe_mode_active: true })
    const error = new Error('listing failed')
    vi.mocked(listInstalledLocal).mockRejectedValueOnce(error)
    const failing = vi.fn<DbCtx['runInTransaction']>().mockRejectedValue(new Error('disk full'))

    await expect(runRetrievalPhase(undefined, failing)).rejects.toBe(error)

    expect(failing).toHaveBeenCalledTimes(1)
  })

  it('returns the resolve failure itself when the capture write rejects', async () => {
    setAppGate(true)
    seedProbeStory({ probe_mode_active: true })
    vi.mocked(listInstalledLocal).mockResolvedValueOnce([])
    const failing = vi.fn<DbCtx['runInTransaction']>().mockRejectedValue(new Error('disk full'))

    const { result } = await runRetrievalPhase(undefined, failing)

    expect(result).toEqual(embedderFailure('init', 'embedder not configured: model-not-installed'))
    expect(failing).toHaveBeenCalledTimes(1)
  })

  // Both gates on is the control: without it a changed window would pass for an uncounted one.
  it.each([
    { gates: 'both gates on', appGate: true, storyGate: true, counted: 1 },
    { gates: 'the story gate off', appGate: true, storyGate: false, counted: 0 },
    { gates: 'the app gate off', appGate: false, storyGate: true, counted: 0 },
  ])(
    'counts the prompt buffer $counted times on a turn with $gates',
    async ({ appGate, storyGate, counted }) => {
      const { runInTransaction } = await probeDb()
      setAppGate(appGate)
      seedProbeStory({ probe_mode_active: storyGate })

      const { result } = await runRetrievalPhase(undefined, runInTransaction)

      expect(result).toEqual({ status: 'completed' })
      expect(lastParams().recentProse).toBe(BUFFER)
      expect(countTokensMock.mock.calls.filter(([text]) => text === BUFFER)).toHaveLength(counted)
    },
  )

  it.each<[string, () => void, PhaseResult]>([
    [
      'an expiry during a pre-read',
      () => {
        readScanEntriesMock.mockImplementationOnce(async () => {
          vi.advanceTimersByTime(300_000)
          return []
        })
      },
      embedderFailure('call', TIMED_OUT_DETAIL),
    ],
    ['a succeeded pass', () => undefined, { status: 'completed' }],
  ])(
    'loses only the capture of %s when the prompt buffer cannot be counted',
    async (_name, arrange, expected) => {
      const { sqlite, runInTransaction } = await probeDb()
      setAppGate(true)
      seedProbeStory({ probe_mode_active: true })
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
      arrange()
      tokenizer.failsOn = BUFFER
      armDeepCapture()

      const { result } = await runRetrievalPhase(undefined, runInTransaction)

      expect(result).toEqual(expected)
      expect(countTokensMock).toHaveBeenCalledWith(BUFFER)
      expect(captureRows(sqlite)).toEqual([])
      expect(peekCaptureMode()).toBe('deep')
    },
  )
})

describe('retrieval phase — failure captures in the pre-reads and the pass', () => {
  const DB_LOCKED = 'database is locked'

  it.each<[string, (error: Error) => Promise<void> | void, number]>([
    [
      'the scene source read',
      async (error) => {
        const entryReads = await import('./entry-reads')
        vi.spyOn(entryReads, 'readSceneSource').mockRejectedValueOnce(error)
      },
      0,
    ],
    [
      'the prompt buffer read',
      (error) => {
        readPromptBufferMock.mockRejectedValueOnce(error)
      },
      0,
    ],
    [
      'the scan entries read',
      (error) => {
        readScanEntriesMock.mockRejectedValueOnce(error)
      },
      9,
    ],
    [
      "the scan text's build",
      (error) => {
        buildScanTextMock.mockImplementationOnce(() => {
          throw error
        })
      },
      9,
    ],
  ])(
    'captures a fault in %s at pre_read with what was read before it, and rethrows it',
    async (_what, arrange, bufferTokens) => {
      const { sqlite, runInTransaction } = await probeDb()
      setAppGate(true)
      seedProbeStory({ probe_mode_active: true })
      const error = new Error(DB_LOCKED)
      await arrange(error)
      const log = spyLogger()

      await expect(runRetrievalPhase(undefined, runInTransaction, undefined, log)).rejects.toBe(
        error,
      )

      const { row, payload } = onlyCapture(sqlite)
      expect(row.failure_reason).toBe('unexpected')
      expect(payload).toMatchObject({
        failure_reason: 'unexpected',
        failure_stage: 'pre_read',
        failure_detail: DB_LOCKED,
        prompt_buffer_tokens: bufferTokens,
        scan_text: '',
      })
      expectNothingRanked(payload)
      expect(log.warn.mock.calls).toEqual([
        ['retrieval.unexpected_failed', { stage: 'pre_read', detail: DB_LOCKED }],
      ])
      expect(runRetrievalMock).not.toHaveBeenCalled()
    },
  )

  // What ctx.db throws: drizzle's error, whose own message is the SQL and its params.
  it.each<[string, CaptureFailureStage, () => Promise<void>]>([
    [
      'story_entries',
      'pre_read',
      async () => {
        seedProbeStory({ probe_mode_active: true })
      },
    ],
    [
      'branches',
      'resolve',
      async () => {
        await seedProbeProviderStory([CACHED_PROVIDER])
        storyVectorDimsMock.mockImplementationOnce((storyId, modelId) =>
          real.storyVectorDims(storyId, modelId, phaseDb),
        )
      },
    ],
  ])(
    "captures and logs SQLite's own reason for a query on %s at %s",
    async (table, stage, seed) => {
      const { sqlite, runInTransaction } = await probeDb()
      setAppGate(true)
      await seed()
      const log = spyLogger()

      phaseDb.sqlite.exec(`ALTER TABLE ${table} RENAME TO renamed_away`)
      try {
        await expect(
          runRetrievalPhase(undefined, runInTransaction, undefined, log),
        ).rejects.toBeInstanceOf(DrizzleQueryError)
      } finally {
        phaseDb.sqlite.exec(`ALTER TABLE renamed_away RENAME TO ${table}`)
      }

      const detail = `no such table: ${table}`
      expect(log.warn.mock.calls).toEqual([['retrieval.unexpected_failed', { stage, detail }]])
      expect(onlyCapture(sqlite).payload).toMatchObject({
        failure_reason: 'unexpected',
        failure_stage: stage,
        failure_detail: detail,
      })
    },
  )

  it('writes nothing and returns aborted for a pre-read fault a cancel raced', async () => {
    const { sqlite, runInTransaction } = await probeDb()
    setAppGate(true)
    seedProbeStory({ probe_mode_active: true })
    const controller = new AbortController()
    readScanEntriesMock.mockImplementationOnce(async () => {
      controller.abort()
      throw new Error('interrupted')
    })

    const { result, log } = await runRetrievalPhase(controller.signal, runInTransaction)

    expect(result).toEqual({ status: 'aborted' })
    expect(captureRows(sqlite)).toEqual([])
    expect(log.warn).not.toHaveBeenCalled()
  })

  // The cause, never the wrapper: a non-embedder fault must reach the orchestrator as itself.
  it('captures a pass fault at its stage with the partial it reached, and rethrows the cause', async () => {
    const { sqlite, runInTransaction } = await probeDb()
    setAppGate(true)
    seedProbeStory({ probe_mode_active: true })
    const cause = new Error('vec0: no such column: distance')
    runRetrievalMock.mockRejectedValue(new RetrievalFaultError(cause, knnPartial()))
    const log = spyLogger()

    await expect(runRetrievalPhase(undefined, runInTransaction, undefined, log)).rejects.toBe(cause)

    const { row, payload } = onlyCapture(sqlite)
    expect(row.failure_reason).toBe('unexpected')
    expect(payload).toMatchObject({
      failure_reason: 'unexpected',
      failure_stage: 'knn',
      failure_detail: 'vec0: no such column: distance',
      prompt_buffer_tokens: 9,
      scan_text: 'I draw the blade.\nThe keep stands.',
    })
    expect(payload.queries.map((q) => q.text)).toEqual([...QUERY_TEXTS])
    expect(payload.structural_floor.map((r) => r.target_id)).toEqual(['loc_keep'])
    expect(log.warn.mock.calls).toEqual([
      ['retrieval.unexpected_failed', { stage: 'knn', detail: 'vec0: no such column: distance' }],
    ])
  })

  it.each<[string, (controller: AbortController) => void]>([
    [
      'a pass fault',
      (controller) => {
        runRetrievalMock.mockImplementation(async () => {
          controller.abort()
          throw new RetrievalFaultError(new Error('vec0: interrupted'), knnPartial())
        })
      },
    ],
    [
      'a throw composing the embed deps',
      (controller) => {
        composeRetrievalEmbedDepsMock.mockImplementationOnce(() => {
          controller.abort()
          throw new Error('no embed bridge')
        })
      },
    ],
  ])('writes nothing and returns aborted for %s a cancel raced', async (_what, arrange) => {
    const { sqlite, runInTransaction } = await probeDb()
    setAppGate(true)
    seedProbeStory({ probe_mode_active: true })
    const controller = new AbortController()
    arrange(controller)

    const { result, log } = await runRetrievalPhase(controller.signal, runInTransaction)

    expect(result).toEqual({ status: 'aborted' })
    expect(captureRows(sqlite)).toEqual([])
    expect(log.warn).not.toHaveBeenCalled()
  })

  it('captures a throw composing the embed deps at sync with nothing reached, and rethrows it', async () => {
    const { sqlite, runInTransaction } = await probeDb()
    setAppGate(true)
    seedProbeStory({ probe_mode_active: true })
    const error = new Error('no embed bridge')
    composeRetrievalEmbedDepsMock.mockImplementationOnce(() => {
      throw error
    })
    const log = spyLogger()

    await expect(runRetrievalPhase(undefined, runInTransaction, undefined, log)).rejects.toBe(error)

    const { payload } = onlyCapture(sqlite)
    expect(payload).toMatchObject({
      failure_reason: 'unexpected',
      failure_stage: 'sync',
      failure_detail: 'no embed bridge',
    })
    expectNothingRanked(payload)
    expect(log.warn.mock.calls).toEqual([
      ['retrieval.unexpected_failed', { stage: 'sync', detail: 'no embed bridge' }],
    ])
    expect(runRetrievalMock).not.toHaveBeenCalled()
  })

  // Only the outer signal makes a stop: a fault raised past the bound is still the fault.
  it.each<[string, string, (error: Error) => void]>([
    [
      'a pre-read fault',
      'pre_read',
      (error) => {
        readScanEntriesMock.mockImplementationOnce(async () => {
          vi.advanceTimersByTime(300_000)
          throw error
        })
      },
    ],
    [
      'a pass fault',
      'knn',
      (error) => {
        runRetrievalMock.mockImplementation(async () => {
          vi.advanceTimersByTime(300_000)
          throw new RetrievalFaultError(error, knnPartial())
        })
      },
    ],
    [
      'a throw composing the embed deps',
      'sync',
      (error) => {
        composeRetrievalEmbedDepsMock.mockImplementationOnce(() => {
          vi.advanceTimersByTime(300_000)
          throw error
        })
      },
    ],
  ])(
    'captures %s raised after the bound expired as unexpected, and rethrows it',
    async (_what, stage, arrange) => {
      const { sqlite, runInTransaction } = await probeDb()
      setAppGate(true)
      seedProbeStory({ probe_mode_active: true })
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
      const error = new Error(DB_LOCKED)
      arrange(error)

      await expect(runRetrievalPhase(undefined, runInTransaction)).rejects.toBe(error)

      expect(onlyCapture(sqlite).payload).toMatchObject({
        failure_reason: 'unexpected',
        failure_stage: stage,
        failure_detail: DB_LOCKED,
      })
    },
  )

  // The check ahead of each capture has passed by then, and the cancel still wins.
  it.each<[string, () => void]>([
    [
      'a resolve throw',
      () => {
        vi.mocked(listInstalledLocal).mockRejectedValueOnce(new Error('listing failed'))
      },
    ],
    [
      'a returned resolve failure',
      () => {
        vi.mocked(listInstalledLocal).mockResolvedValueOnce([])
      },
    ],
    [
      'an expiry at resolve',
      () => {
        vi.mocked(listInstalledLocal).mockImplementationOnce(async () => {
          vi.advanceTimersByTime(300_000)
          return [installedModel('Xenova/all-MiniLM-L6-v2')]
        })
      },
    ],
    [
      'a pre-read throw',
      () => {
        readScanEntriesMock.mockRejectedValueOnce(new Error(DB_LOCKED))
      },
    ],
    [
      'an expiry at pre_read',
      () => {
        readScanEntriesMock.mockImplementationOnce(async () => {
          vi.advanceTimersByTime(300_000)
          return []
        })
      },
    ],
    [
      'a pass fault',
      () => {
        runRetrievalMock.mockRejectedValue(
          new RetrievalFaultError(new Error(DB_LOCKED), knnPartial()),
        )
      },
    ],
    [
      'a throw composing the embed deps',
      () => {
        composeRetrievalEmbedDepsMock.mockImplementationOnce(() => {
          throw new Error('no embed bridge')
        })
      },
    ],
    [
      'a failure the pass returned',
      () => {
        runRetrievalMock.mockResolvedValue(
          retrievalFailure({ reason: 'call', detail: 'provider unreachable', staleCount: null }),
        )
      },
    ],
  ])(
    'returns aborted for a cancel that lands during the capture write of %s',
    async (_what, arrange) => {
      setAppGate(true)
      seedProbeStory({ probe_mode_active: true })
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
      arrange()
      const controller = new AbortController()
      const write = vi.fn<DbCtx['runInTransaction']>(async () => {
        // A turn of the event loop first, so a write the phase does not await misses the cancel.
        await new Promise((resolve) => setImmediate(resolve))
        controller.abort()
      })

      const { result } = await runRetrievalPhase(controller.signal, write)

      expect(result).toEqual({ status: 'aborted' })
      expect(write).toHaveBeenCalledTimes(1)
    },
  )

  // Only a failure turns into a stop after the fact: the bumps are already dispatched.
  it('stays completed for a cancel that lands after the last awareness bump', async () => {
    seedOpenStory()
    const controller = new AbortController()
    const log = spyLogger()
    log.debug.mockImplementation((event) => {
      if (event === 'retrieval.bump_dispatch') controller.abort()
    })

    const { result } = await runRetrievalPhase(controller.signal, undefined, undefined, log)

    expect(controller.signal.aborted).toBe(true)
    expect(result).toEqual({ status: 'completed' })
  })

  it('captures a failed sync embed at sync with its own reason and detail', async () => {
    const { sqlite, runInTransaction } = await probeDb()
    setAppGate(true)
    seedProbeStory({ probe_mode_active: true })
    runRetrievalMock.mockResolvedValue(
      retrievalFailure(
        { reason: 'call', detail: 'embedder session died', staleCount: 4 },
        { stage: 'sync' },
      ),
    )

    const { result } = await runRetrievalPhase(undefined, runInTransaction)

    expect(result).toEqual({
      status: 'failed',
      error: { kind: 'embedder', reason: 'call', detail: 'embedder session died', staleCount: 4 },
    })
    expect(onlyCapture(sqlite).payload).toMatchObject({
      failure_reason: 'call',
      failure_stage: 'sync',
      failure_detail: 'embedder session died',
    })
  })

  // An empty pool is a cold start, not a failure.
  it('writes all three failure fields null for a pass over an empty pool', async () => {
    const { sqlite, runInTransaction } = await probeDb()
    setAppGate(true)
    seedProbeStory({ probe_mode_active: true })
    runRetrievalMock.mockResolvedValue(retrievalSuccess())

    const { result } = await runRetrievalPhase(undefined, runInTransaction)

    expect(result).toEqual({ status: 'completed' })
    const { row, payload } = onlyCapture(sqlite)
    expect(row.failure_reason).toBeNull()
    expect(payload).toMatchObject({
      failure_reason: null,
      failure_stage: null,
      failure_detail: null,
    })
    expect(Object.values(payload.funnels).map((f) => f.pool_size)).toEqual([0, 0, 0, 0, 0])
  })

  // With the probe off, the log is the only record of the stage.
  it('logs an unexpected fault with both gates off, writing no capture', async () => {
    const { sqlite, runInTransaction } = await probeDb()
    seedProbeStory({ probe_mode_active: false })
    const error = new Error(DB_LOCKED)
    readScanEntriesMock.mockRejectedValueOnce(error)
    const log = spyLogger()

    await expect(runRetrievalPhase(undefined, runInTransaction, undefined, log)).rejects.toBe(error)

    expect(captureRows(sqlite)).toEqual([])
    expect(log.warn).toHaveBeenCalledWith('retrieval.unexpected_failed', {
      stage: 'pre_read',
      detail: DB_LOCKED,
    })
  })

  // The log carries the value the capture stores, a known key redacted.
  it('logs and captures an unexpected fault with a known key redacted', async () => {
    const { sqlite, runInTransaction } = await probeDb()
    setAppGate(true)
    seedProbeStory({ probe_mode_active: true })
    registerProviderSecrets({ apiKey: 'sk-live-4f9a2c7e1b' })
    const error = new Error('scan read failed: auth sk-live-4f9a2c7e1b rejected')
    readScanEntriesMock.mockRejectedValueOnce(error)
    const log = spyLogger()

    await expect(runRetrievalPhase(undefined, runInTransaction, undefined, log)).rejects.toBe(error)

    const redacted = 'scan read failed: auth *** rejected'
    expect(log.warn).toHaveBeenCalledWith('retrieval.unexpected_failed', {
      stage: 'pre_read',
      detail: redacted,
    })
    expect(onlyCapture(sqlite).payload.failure_detail).toBe(redacted)
  })

  // A capture that fails to write never replaces the error the phase rethrows.
  it('rethrows the pre-read fault itself when the capture write rejects too', async () => {
    setAppGate(true)
    seedProbeStory({ probe_mode_active: true })
    const error = new Error(DB_LOCKED)
    readScanEntriesMock.mockRejectedValueOnce(error)
    const failing = vi.fn<DbCtx['runInTransaction']>().mockRejectedValue(new Error('disk full'))

    await expect(runRetrievalPhase(undefined, failing)).rejects.toBe(error)

    expect(failing).toHaveBeenCalledTimes(1)
  })

  it('rethrows the pre-read fault itself when the prompt buffer cannot be counted', async () => {
    const { sqlite, runInTransaction } = await probeDb()
    setAppGate(true)
    seedProbeStory({ probe_mode_active: true })
    const error = new Error(DB_LOCKED)
    readScanEntriesMock.mockRejectedValueOnce(error)
    tokenizer.failsOn = BUFFER

    await expect(runRetrievalPhase(undefined, runInTransaction)).rejects.toBe(error)

    expect(countTokensMock).toHaveBeenCalledWith(BUFFER)
    expect(captureRows(sqlite)).toEqual([])
  })

  it('captures a thrown string inside the pass as its text and rethrows the string', async () => {
    const { sqlite, runInTransaction } = await probeDb()
    setAppGate(true)
    seedProbeStory({ probe_mode_active: true })
    runRetrievalMock.mockRejectedValue(
      new RetrievalFaultError('vec0 bridge gone', retrievalPartial({ stage: 'source_load' })),
    )

    await expect(runRetrievalPhase(undefined, runInTransaction)).rejects.toBe('vec0 bridge gone')

    expect(onlyCapture(sqlite).payload).toMatchObject({
      failure_reason: 'unexpected',
      failure_stage: 'source_load',
      failure_detail: 'vec0 bridge gone',
    })
  })
})

// What the probe's capture list names a capture by (probe.md → What gets captured).
describe('retrieval phase — what a capture is listed by', () => {
  // Led by an emoji, two UTF-16 units, so a cut by units can't pass for one by code points.
  const ACTION =
    '🌊 I draw the blade, step over the broken threshold into the flooded hall, and call out for the courier who never came back from the archive the night the tide rose early.'

  it.each<[string, () => RetrievalOutcome]>([
    ['a succeeded pass', () => OK_OUTCOME],
    [
      'a failed pass',
      () =>
        retrievalFailure(
          { reason: 'call', detail: 'provider unreachable', staleCount: null },
          { stage: 'sync' },
        ),
    ],
  ])(
    "carries the run's action id, the tail's position and the action's first 120 characters on %s",
    async (_label, outcome) => {
      const { sqlite, runInTransaction } = await probeDb()
      setAppGate(true)
      // Positions past the window's length, so a count of the loaded entries can't pass for one.
      seedOpenStory({
        settings: { probe_mode_active: true },
        entries: [
          entry(11, 'opening', 'The keep stands.', meta()),
          entry(12, 'user_action', ACTION, meta()),
        ],
      })
      runRetrievalMock.mockResolvedValue(outcome())

      await runRetrievalPhase(undefined, runInTransaction, 'act_capture_9')

      const payload = payloadOf(captureRows(sqlite)[0])
      expect(payload).toMatchObject({
        action_id: 'act_capture_9',
        entry_number: 12,
        action_excerpt: ACTION.slice(0, 121),
      })
      expect('chapter_id' in payload).toBe(false)
    },
  )

  // The scan surface opens with the action too, so only a short one tells the two apart.
  it('carries a short action alone, none of the turn before it', async () => {
    const { sqlite, runInTransaction } = await probeDb()
    setAppGate(true)
    seedProbeStory({ probe_mode_active: true })

    await runRetrievalPhase(undefined, runInTransaction)

    expect(payloadOf(captureRows(sqlite)[0]).action_excerpt).toBe('I draw the blade.')
  })

  const earlierAction = entry(1, 'user_action', ACTION, meta())
  it.each<[string, StoryEntry[]]>([
    ['the opening', [entry(2, 'opening', 'The keep stands.', meta())]],
    ['a reply', [earlierAction, entry(2, 'ai_reply', 'The gate groans open.', meta())]],
    ['a system entry', [earlierAction, entry(2, 'system', 'The model did not answer.')]],
  ])('writes an empty excerpt when the tail is %s', async (_label, entries) => {
    const { sqlite, runInTransaction } = await probeDb()
    setAppGate(true)
    seedOpenStory({ settings: { probe_mode_active: true }, entries })

    await runRetrievalPhase(undefined, runInTransaction)

    const payload = payloadOf(captureRows(sqlite)[0])
    expect(payload.action_excerpt).toBe('')
    expect(payload.entry_number).toBe(2)
  })

  it.each<[string, number[], number]>([
    ['no chapter closed', [], 1],
    ['three chapters closed', [1, 2, 3], 4],
    // Past the highest, not the count: the two part once the numbers skip.
    ['closed chapters 1 and 4', [4, 1], 5],
  ])('numbers the open chapter with %s', async (_label, closed, expected) => {
    const { sqlite, runInTransaction } = await probeDb()
    setAppGate(true)
    seedProbeStory({ probe_mode_active: true })
    chaptersStore.hydrate(
      'b1',
      closed.map((n) => storeChapter(n)),
    )

    await runRetrievalPhase(undefined, runInTransaction)

    expect(payloadOf(captureRows(sqlite)[0]).chapter_number).toBe(expected)
  })

  it("numbers the open chapter by the run's own branch", async () => {
    const { sqlite, runInTransaction } = await probeDb()
    sqlite.exec(
      "INSERT INTO branches (id, story_id, name, created_at) VALUES ('b2', 's1', 'fork', 1)",
    )
    setAppGate(true)
    seedOpenStory({ settings: { probe_mode_active: true } })
    openOnBranch('b2')
    hydrateEntries(phaseDb, 'b2', [
      { ...entry(2, 'user_action', 'I draw the blade.', meta()), branchId: 'b2' },
    ])
    chaptersStore.hydrate(
      'b2',
      [1, 2, 3].map((n) => ({ ...storeChapter(n), branchId: 'b2' })),
    )

    await runRetrievalPhase(undefined, runInTransaction, undefined, undefined, 'b2')

    const { row, payload } = onlyCapture(sqlite)
    expect(row.branch_id).toBe('b2')
    expect(payload.chapter_number).toBe(4)
  })

  it("carries the time it was taken and the story's buffer settings", async () => {
    const { sqlite, runInTransaction } = await probeDb()
    setAppGate(true)
    seedProbeStory({
      probe_mode_active: true,
      fullChapterInBuffer: true,
      partialChapterBuffer: 7,
      protectedBuffer: 3,
    })
    vi.useFakeTimers({ toFake: ['Date'], now: 1_700_000_000_123 })

    await runRetrievalPhase(undefined, runInTransaction)

    const { row, payload } = onlyCapture(sqlite)
    expect(row.captured_at).toBe(1_700_000_000_123)
    expect(payload.captured_at).toBe(1_700_000_000_123)
    expect(payload.params).toMatchObject({
      fullChapterInBuffer: true,
      partialChapterBuffer: 7,
      protectedBuffer: 3,
    })
  })

  it("carries the story's whole keywordRetrieval", async () => {
    const { sqlite, runInTransaction } = await probeDb()
    setAppGate(true)
    // Unlike the defaults in every field, so a snapshot of the code defaults can't agree.
    const keywordRetrieval: StorySettings['keywordRetrieval'] = {
      mode: 'inject',
      budgetShare: 0.3,
      scanEntries: 3,
      cascade: true,
      cascadeMaxDepth: 4,
    }
    const settings = seedProbeStory({ probe_mode_active: true, keywordRetrieval })
    // An edit landing mid-pass is not what this pass ran with.
    runRetrievalMock.mockImplementation(async () => {
      currentStoryStore.set({
        ...currentStoryStore.getCurrentStory()!,
        settings: { ...settings, keywordRetrieval: STORY_SETTINGS_DEFAULTS.keywordRetrieval },
      })
      return OK_OUTCOME
    })

    await runRetrievalPhase(undefined, runInTransaction)

    expect(payloadOf(captureRows(sqlite)[0]).params.keywordRetrieval).toEqual(keywordRetrieval)
  })
})
