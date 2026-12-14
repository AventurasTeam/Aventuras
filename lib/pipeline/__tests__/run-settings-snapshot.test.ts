import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { submitTurn } from '@/lib/actions'
import { openStory } from '@/lib/actions/turns/__tests__/fixtures'
import type { ActionOutcome, GroupOutcome } from '@/lib/actions/types'
import { __resetHttpCallKnownSecrets, getDiagnosticsSnapshot } from '@/lib/diagnostics'
import {
  CHAPTER_CLOSE_KIND,
  CLOSE_TARGET,
  definePipeline,
  ensureChapterClosePipelineRegistered,
  getPipeline,
  preflightSnapshot,
  runPipeline,
  runPreflight,
  type PhaseContext,
  type PhaseEmittedEvent,
  type PhaseFn,
  type PhaseResult,
  type PreflightSnapshot,
  type ResolverInput,
} from '@/lib/pipeline'
import { retrievalSuccess } from '@/lib/retrieval/__tests__/outcome'
import {
  appSettingsStore,
  currentStoryStore,
  entriesStore,
  hydrateAppSettings,
  type AppSettingsSnapshot,
} from '@/lib/stores'

import { expectRan, makeHarness, resetSingletons } from './harness'
import { phaseContextFor } from './phase-context'
import {
  chatReply,
  recordingFetch,
  sseReply,
  toolCallReply,
  type RecordedRequest,
} from './recording-fetch'
import {
  METADATA_REPLY,
  openCloseFixture,
  type CloseFixture,
} from '../definitions/__tests__/close-fixture'
import { closeAgentPhase } from '../definitions/chapter-close-agent'
import { closeMetadataPhase } from '../definitions/chapter-close-metadata'
import { __setCloseAgentSlots, type CloseAgentSlots } from '../definitions/close-agent/slots'
import type { CloseTaskDef } from '../definitions/close-agent/task'
import { readToolSchema, type ReadTool } from '../definitions/close-agent/tool'
import { setCloseRange } from '../definitions/close-intermediates'
import type { RunSettings } from '../types'

// The retrieval phase's own coverage lives in per-turn-retrieval.test.ts; here it only lets the
// turn through, where its real pass would reach for a DB bridge the harness has no counterpart for.
vi.mock('@/lib/retrieval', async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>()
  return { ...actual, runRetrieval: vi.fn(async () => OK_RETRIEVAL) }
})

// The retrieval phase resolves the story's embedder live; no bridge exists here to list through.
vi.mock('@/lib/embedder/local/runtime', async (importOriginal) => {
  const { installedModel } = await import('@/lib/embedder/__tests__/installed-fixtures')
  return {
    ...(await importOriginal<Record<string, unknown>>()),
    listInstalledLocal: vi.fn(async () => [installedModel('Xenova/all-MiniLM-L6-v2')]),
  }
})

const OK_RETRIEVAL = retrievalSuccess()

const base = { affordance: 'invisible', gateBehavior: 'hard-gate', concurrencyPolicy: {} } as const

// One provider under `apiKey`: the key is what a test reads back to tell two snapshots apart.
function keyed(apiKey: string) {
  return {
    providers: [
      {
        id: 'prov-1',
        type: 'openai-compatible',
        displayName: 'Local',
        apiKey,
        endpoint: 'http://x/v1',
        favoriteModelIds: [],
      },
    ],
    profiles: [],
    assignments: {},
    defaultProviderId: 'prov-1',
    diagnostics: { enabled: false, debug_level_enabled: false },
  }
}

// A real write: hydrate re-parses the edited live settings and registers their keys.
async function rewrite(
  edit: (settings: AppSettingsSnapshot) => AppSettingsSnapshot,
): Promise<void> {
  const result = await hydrateAppSettings(async () => edit(appSettingsStore.getAppSettings()))
  if (result.status !== 'ok') throw new Error(`settings write refused: ${result.error}`)
}

const rekey =
  (apiKey: string) =>
  (settings: AppSettingsSnapshot): AppSettingsSnapshot => ({
    ...settings,
    providers: settings.providers.map((provider) => ({ ...provider, apiKey })),
  })

const keyOf = (snapshot: RunSettings | undefined): string | undefined =>
  snapshot?.appSettings.providers[0]?.apiKey

// Pre-flight hands a `when` predicate the very snapshot it validates; false skips the resolve.
function preflightProbe(into: PreflightSnapshot[]): ResolverInput {
  return {
    target: 'narrative',
    when: (snapshot) => {
      into.push(snapshot)
      return false
    },
  }
}

function recording(into: RunSettings[], then?: () => Promise<void>): PhaseFn {
  return async function* (phase: PhaseContext): AsyncGenerator<never, PhaseResult> {
    into.push(phase.runSettings)
    await then?.()
    return { status: 'completed' }
  }
}

// Two classifier profiles on one provider: the request's model id says which one a call ran on.
const TURN_CONFIG = {
  providers: [
    {
      id: 'prov-turn',
      type: 'openai-compatible',
      displayName: 'Local',
      apiKey: 'sk-turn-0001',
      endpoint: 'http://turn.example.test/v1',
      favoriteModelIds: [],
    },
  ],
  profiles: [
    {
      id: 'prof-narrative',
      kind: 'narrative',
      name: 'Narrative',
      modelRef: { providerId: 'prov-turn', modelId: 'narrative-model' },
    },
    {
      id: 'prof-classifier-a',
      kind: 'agent',
      name: 'Classifier A',
      modelRef: { providerId: 'prov-turn', modelId: 'classifier-a' },
    },
    {
      id: 'prof-classifier-b',
      kind: 'agent',
      name: 'Classifier B',
      modelRef: { providerId: 'prov-turn', modelId: 'classifier-b' },
    },
  ],
  assignments: { classifier: 'prof-classifier-a' },
  defaultProviderId: 'prov-turn',
  diagnostics: { enabled: false, debug_level_enabled: false },
}

// The fallback classifier's call: a 400 fails it at once, so the turn completes with no retry.
function refused(): Response {
  return new Response(JSON.stringify({ error: { message: 'refused' } }), {
    status: 400,
    headers: { 'content-type': 'application/json' },
  })
}

const OLD_KEY = 'sk-close-old-0001'
const NEW_KEY = 'sk-close-new-0002'

// A read tool, so a step's call writes nothing and the task goes on to its next step.
const ECHO: ReadTool = {
  kind: 'read',
  name: 'echo',
  description: 'Answer with a fixed value.',
  schema: readToolSchema({}),
  ids: {},
  read: async () => ({ output: { ok: true }, rows: [], read: [] }),
}

const ECHO_TASK: CloseTaskDef & { task: 'lore' } = {
  task: 'lore',
  tools: [ECHO],
  readFields: {},
  start: async () => ({ show: 'the chapter', seeds: [] }),
  render: () => ({ system: 'The chapter.', user: 'Call echo once, then stop.' }),
}

const ECHO_ONLY: CloseAgentSlots = {
  before: [],
  perPart: [{ kind: 'task', def: ECHO_TASK }],
  after: [],
}

// A close's calls as an OpenAI-compatible server answers them: the metadata reply, then one task
// that calls echo once and stops. `atFirstStep` runs before step 1 is answered.
function closeServer(atFirstStep?: () => Promise<void>) {
  let steps = 0
  return recordingFetch(async (request) => {
    if (!Array.isArray(request.body.tools)) return chatReply(JSON.stringify(METADATA_REPLY))
    steps += 1
    if (steps > 1) return chatReply('Nothing more to record.')
    await atFirstStep?.()
    return toolCallReply({ id: 'call_echo', name: 'echo', arguments: '{}' })
  })
}

const toolSteps = (requests: readonly RecordedRequest[]): RecordedRequest[] =>
  requests.filter((request) => Array.isArray(request.body.tools))

function closeContext(f: CloseFixture): PhaseContext {
  const intermediates: Record<string, unknown> = {}
  setCloseRange(intermediates, {
    chapterId: 'chap_snapshot',
    startEntryId: f.entries[0]!.id,
    endEntryId: f.replyIds[2]!,
  })
  return phaseContextFor({
    actionId: 'act_snapshot_close',
    intermediates,
    db: f.ctx.db,
    runInTransaction: f.ctx.runInTransaction,
    storyId: f.storyId,
    branchId: f.branchId,
  })
}

// Answers each group as landed without applying it, so the range stays open for the next close.
async function drainUnapplied(
  gen: AsyncGenerator<PhaseEmittedEvent, PhaseResult, GroupOutcome | undefined>,
): Promise<PhaseResult> {
  let reply: GroupOutcome | undefined
  for (;;) {
    const next = await gen.next(reply)
    if (next.done) return next.value
    const event = next.value
    reply =
      event.type === 'delta_group_emitted'
        ? { status: 'ok', outcomes: event.actions.map((): ActionOutcome => ({ status: 'landed' })) }
        : undefined
  }
}

async function runClose(ctx: PhaseContext): Promise<void> {
  expect(await drainUnapplied(closeMetadataPhase(ctx))).toEqual({ status: 'completed' })
  expect(await drainUnapplied(closeAgentPhase(ctx))).toEqual({ status: 'completed' })
}

describe("a run's settings snapshot", () => {
  beforeEach(() => resetSingletons())
  afterEach(() => resetSingletons())

  it('hands every phase, both branches of a parallel node included, the object pre-flight validated', async () => {
    const { ctx } = await makeHarness()
    const validated: PreflightSnapshot[] = []
    const seen: RunSettings[] = []
    definePipeline({
      kind: 'snapshot-shared',
      phases: [
        { name: 'first', run: recording(seen), resolves: [preflightProbe(validated)] },
        { name: 'second', run: recording(seen) },
        {
          name: 'group',
          parallel: [
            { name: 'left', run: recording(seen) },
            { name: 'right', run: recording(seen) },
          ],
        },
      ],
      ...base,
    })

    expect(expectRan(await runPipeline('snapshot-shared', ctx)).outcome).toBe('completed')

    expect(validated).toHaveLength(1)
    expect(seen).toHaveLength(4)
    for (const snapshot of seen) expect(snapshot).toBe(validated[0])
  })

  it("keeps a write made during the first phase out of the second phase's snapshot", async () => {
    const { ctx } = await makeHarness()
    expect(await hydrateAppSettings(async () => keyed('sk-before'))).toEqual({ status: 'ok' })
    const seen: RunSettings[] = []
    definePipeline({
      kind: 'snapshot-mid-run-write',
      phases: [
        { name: 'writes', run: recording(seen, () => rewrite(rekey('sk-after'))) },
        { name: 'reads', run: recording(seen) },
      ],
      ...base,
    })

    expect(expectRan(await runPipeline('snapshot-mid-run-write', ctx)).outcome).toBe('completed')

    expect(appSettingsStore.getAppSettings().providers[0]?.apiKey).toBe('sk-after')
    expect(seen).toHaveLength(2)
    expect(seen[1]).toBe(seen[0])
    expect(keyOf(seen[1])).toBe('sk-before')
  })

  it("gives a chained successor's phases the snapshot its own pre-flight took after its origin wrote", async () => {
    const { ctx } = await makeHarness()
    expect(await hydrateAppSettings(async () => keyed('sk-origin'))).toEqual({ status: 'ok' })
    const validated: PreflightSnapshot[] = []
    const origin: RunSettings[] = []
    const successor: RunSettings[] = []
    definePipeline({
      kind: 'snapshot-successor',
      phases: [
        {
          name: 'successor-phase',
          run: recording(successor),
          resolves: [preflightProbe(validated)],
        },
      ],
      ...base,
    })
    definePipeline({
      kind: 'snapshot-origin',
      phases: [
        {
          name: 'origin-phase',
          run: recording(origin, () => rewrite(rekey('sk-successor'))),
          resolves: [preflightProbe(validated)],
        },
      ],
      chainsTo: () => 'snapshot-successor',
      ...base,
    })

    expect(expectRan(await runPipeline('snapshot-origin', ctx)).outcome).toBe('completed')

    expect(validated).toHaveLength(2)
    expect(origin).toHaveLength(1)
    expect(successor).toHaveLength(1)
    expect(origin[0]).toBe(validated[0])
    expect(successor[0]).toBe(validated[1])
    expect(keyOf(origin[0])).toBe('sk-origin')
    expect(keyOf(successor[0])).toBe('sk-successor')
  })
})

describe('a classifier slot moved mid-turn', () => {
  beforeEach(() => resetSingletons())
  afterEach(() => {
    vi.unstubAllGlobals()
    resetSingletons()
  })

  it("keeps the turn's fallback classifier on the old profile's model and moves the next turn's", async () => {
    const { ctx, db } = await makeHarness()
    await openStory(db, 's1', 'b1')
    entriesStore.hydrate('b1', [])
    expect(await hydrateAppSettings(async () => TURN_CONFIG)).toEqual({ status: 'ok' })
    let moved = false
    const server = recordingFetch(async (request) => {
      if (request.body.stream !== true) return refused()
      if (!moved) {
        moved = true
        await rewrite((settings) => ({
          ...settings,
          assignments: { ...settings.assignments, classifier: 'prof-classifier-b' },
        }))
      }
      return sseReply(['The gate swings open.'])
    })
    vi.stubGlobal('fetch', server.fetch)
    const classifierModels = (): unknown[] =>
      server.requests
        .filter((request) => request.body.stream !== true)
        .map((request) => request.body.model)

    const first = await submitTurn(
      { storyId: 's1', branchId: 'b1' },
      { content: 'I push the gate.', composerMode: 'do' },
      ctx,
    )

    expect(expectRan(first).outcome).toBe('completed')
    expect(moved).toBe(true)
    const firstTurn = classifierModels()
    expect(firstTurn.length).toBeGreaterThan(0)
    expect(new Set(firstTurn)).toEqual(new Set(['classifier-a']))

    const second = await submitTurn(
      { storyId: 's1', branchId: 'b1' },
      { content: 'I step through.', composerMode: 'do' },
      ctx,
    )

    expect(expectRan(second).outcome).toBe('completed')
    const secondTurn = classifierModels().slice(firstTurn.length)
    expect(secondTurn.length).toBeGreaterThan(0)
    expect(new Set(secondTurn)).toEqual(new Set(['classifier-b']))
  })
})

describe("a close's tool steps under a key replaced mid-close", () => {
  let f: CloseFixture

  beforeEach(async () => {
    resetSingletons()
    __resetHttpCallKnownSecrets()
    __setCloseAgentSlots(ECHO_ONLY)
    f = await openCloseFixture()
    await rewrite(rekey(OLD_KEY))
  })
  afterEach(() => {
    __setCloseAgentSlots(undefined)
    vi.unstubAllGlobals()
    resetSingletons()
  })

  it('sends the later step on the old key, and the next close on the new', async () => {
    const first = closeServer(() => rewrite(rekey(NEW_KEY)))
    vi.stubGlobal('fetch', first.fetch)

    await runClose(closeContext(f))

    expect(appSettingsStore.getAppSettings().providers.map((p) => p.apiKey)).toEqual([NEW_KEY])
    const steps = toolSteps(first.requests)
    expect(steps).toHaveLength(2)
    expect(steps.map((step) => step.headers.authorization)).toEqual([
      `Bearer ${OLD_KEY}`,
      `Bearer ${OLD_KEY}`,
    ])

    const second = closeServer()
    vi.stubGlobal('fetch', second.fetch)

    await runClose(closeContext(f))

    expect(toolSteps(second.requests)).toHaveLength(2)
    expect(new Set(second.requests.map((request) => request.headers.authorization))).toEqual(
      new Set([`Bearer ${NEW_KEY}`]),
    )
  })

  it("hides the replaced key in the later step's captured call", async () => {
    const server = closeServer(() => rewrite(rekey(NEW_KEY)))
    vi.stubGlobal('fetch', server.fetch)

    await runClose(closeContext(f))

    expect(toolSteps(server.requests)[1]?.headers.authorization).toBe(`Bearer ${OLD_KEY}`)
    const captured = getDiagnosticsSnapshot().httpCalls.filter(
      (call) => typeof call.requestBody === 'string' && call.requestBody.includes('"tools"'),
    )
    expect(captured).toHaveLength(2)
    const later = captured[1]!
    expect(later.requestHeaders.authorization).toBe('***')
    expect(JSON.stringify([later.url, later.requestHeaders, later.requestBody])).not.toContain(
      OLD_KEY,
    )
  })

  it('keeps sending to a provider removed between two steps, and the next pre-flight fails', async () => {
    const server = closeServer(() => rewrite((settings) => ({ ...settings, providers: [] })))
    vi.stubGlobal('fetch', server.fetch)

    await runClose(closeContext(f))

    expect(appSettingsStore.getAppSettings().providers).toEqual([])
    const steps = toolSteps(server.requests)
    expect(steps).toHaveLength(2)
    expect(steps[1]!.url).toBe(steps[0]!.url)
    expect(steps[1]!.headers.authorization).toBe(`Bearer ${OLD_KEY}`)
    ensureChapterClosePipelineRegistered()
    expect(
      runPreflight(
        getPipeline(CHAPTER_CLOSE_KIND),
        preflightSnapshot(currentStoryStore.getCurrentStory()?.settings),
      ),
    ).toMatchObject({ kind: 'config-resolver', failure: 'provider-missing', target: CLOSE_TARGET })
  })
})
