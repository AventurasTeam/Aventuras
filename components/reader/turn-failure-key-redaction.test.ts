import type { DatabaseSync } from 'node:sqlite'

import { eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { submitTurn, writeSystemEntry } from '@/lib/actions'
import { openStory, STORY_SETTINGS } from '@/lib/actions/turns/__tests__/fixtures'
import { branches, stories, storyEntries, type StorySettings } from '@/lib/db'
import { createTestDb, makeCallback } from '@/lib/db/__tests__/test-db'
import { __resetHttpCallKnownSecrets, getDiagnosticsSnapshot } from '@/lib/diagnostics'
import type { PipelineError, RunCtx } from '@/lib/pipeline'
import { expectRan, resetSingletons } from '@/lib/pipeline/__tests__/harness'
import {
  recordingFetch,
  sseReply,
  type RecordedRequest,
} from '@/lib/pipeline/__tests__/recording-fetch'
import { currentStoryStore, entriesStore, hydrateAppSettings, rehydrateStories } from '@/lib/stores'

import { describeTurnFailure, toSystemFailureMeta } from './system-entry-actions'

vi.mock('expo-router', () => ({ useRouter: () => ({}) }))
vi.mock('@/hooks/use-surface-navigate', () => ({ useSurfaceNavigate: () => () => {} }))

const KEY = 'sk-made-up-4f9a2c7e1b'
const BRANCH = { storyId: 's1', branchId: 'b1' }
const SUBMISSION = { content: 'I push the gate.', composerMode: 'do' }

// The cached dim skips the run's dim probe, so the first request is the retrieval pass's own embed.
const SETTINGS = {
  providers: [
    {
      id: 'prov-1',
      type: 'openai-compatible',
      displayName: 'Gateway',
      apiKey: KEY,
      endpoint: 'http://gateway.example.test/v1',
      favoriteModelIds: [],
      cachedModels: [
        { id: 'embed-model', capabilities: { embedding: true, embeddingDim: 2 }, custom: true },
      ],
    },
  ],
  profiles: [
    {
      id: 'np',
      kind: 'narrative',
      name: 'Narrative',
      modelRef: { providerId: 'prov-1', modelId: 'narrative-model' },
    },
  ],
  assignments: { classifier: 'np' },
  defaultProviderId: 'prov-1',
  diagnostics: { enabled: true, debug_level_enabled: true },
}

const PROVIDER_EMBEDDER: StorySettings = {
  ...STORY_SETTINGS,
  embeddingBackend: 'provider',
  embedding_provider_id: 'prov-1',
  embedding_model_id: 'embed-model',
}

const isEmbed = (request: RecordedRequest): boolean => request.url.endsWith('/embeddings')

function refusal(status: number, error: Record<string, unknown>): Response {
  return new Response(JSON.stringify({ error }), {
    status,
    headers: { 'content-type': 'application/json' },
  })
}

function embeddings(request: RecordedRequest): Response {
  const input = request.body.input as string[]
  return new Response(
    JSON.stringify({
      data: input.map(() => ({ object: 'embedding', embedding: [1, 0] })),
      model: 'embed-model',
      usage: { prompt_tokens: 1, total_tokens: 1 },
    }),
    { status: 200, headers: { 'content-type': 'application/json' } },
  )
}

let sqlite: DatabaseSync
let ctx: RunCtx

/** Sends a turn the server fails, then saves its failure as the reader does. */
async function failedTurn(respond: (request: RecordedRequest) => Response): Promise<{
  error: PipelineError | undefined
  requests: readonly RecordedRequest[]
  savedDetail: string | undefined
}> {
  const server = recordingFetch(respond)
  vi.stubGlobal('fetch', server.fetch)
  const run = expectRan(await submitTurn(BRANCH, SUBMISSION, ctx))
  if (run.outcome !== 'failed') throw new Error(`the turn ended ${run.outcome}`)
  const { error } = run
  await writeSystemEntry(
    {
      branchId: BRANCH.branchId,
      content: describeTurnFailure(error).content,
      failure: toSystemFailureMeta(error, SUBMISSION),
    },
    ctx,
  )
  const [saved] = await ctx.db.select().from(storyEntries).where(eq(storyEntries.kind, 'system'))
  return { error, requests: server.requests, savedDetail: saved?.metadata?.systemFailure?.detail }
}

const loggedDetail = (kind: string, field = 'errorDetail'): unknown =>
  getDiagnosticsSnapshot().logEntries.find((entry) => entry.kind === kind)?.fields?.[field]

/** All diagnostics hold (logs, calls, turn captures) and the entry, branch and delta rows, as text. */
const heldAndSaved = (): string =>
  JSON.stringify([
    getDiagnosticsSnapshot(),
    sqlite.prepare('SELECT * FROM story_entries').all(),
    sqlite.prepare('SELECT * FROM branches').all(),
    sqlite.prepare('SELECT * FROM deltas').all(),
  ])

// observability.md → Net effect.
describe("what a refused call leaves behind, when the provider's error quotes the key", () => {
  beforeEach(async () => {
    resetSingletons()
    __resetHttpCallKnownSecrets()
    const testDb = await createTestDb()
    ;({ sqlite } = testDb)
    const { db, runInTransaction } = testDb
    ctx = { ...BRANCH, db, runInTransaction }
    // The retrieval pass reads through the desktop bridge rather than the run's db.
    vi.stubGlobal('window', {
      aventurasDb: {
        query: makeCallback(sqlite),
        exec: async (sql: string) => sqlite.exec(sql),
      },
    })
    await db.insert(stories).values({ id: 's1', title: 'T', createdAt: 1, updatedAt: 1 })
    await db.insert(branches).values({ id: 'b1', storyId: 's1', name: 'm', createdAt: 1 })
    await openStory(db, 's1', 'b1')
    await db.update(stories).set({ settings: PROVIDER_EMBEDDER }).where(eq(stories.id, 's1'))
    await rehydrateStories(db)
    const open = currentStoryStore.getCurrentStory()
    if (open === null) throw new Error('openStory left no story open')
    currentStoryStore.set({ ...open, settings: PROVIDER_EMBEDDER })
    entriesStore.hydrate('b1', [])
    expect(await hydrateAppSettings(async () => SETTINGS)).toEqual({ status: 'ok' })
  })
  afterEach(() => {
    vi.unstubAllGlobals()
    resetSingletons()
    __resetHttpCallKnownSecrets()
  })

  it('hides it when the retrieval embed is refused', async () => {
    const { error, requests, savedDetail } = await failedTurn(() =>
      refusal(401, { message: `Incorrect API key provided: ${KEY}.` }),
    )

    expect(requests.map(isEmbed)).toEqual([true])
    const detail = 'APICallError: Incorrect API key provided: ***.'
    expect(error).toMatchObject({ kind: 'embedder', reason: 'init', detail })
    expect(loggedDetail('pipeline.phase_failed')).toBe(detail)
    expect(savedDetail).toBe(`init: ${detail} (1 rows)`)
    expect(heldAndSaved()).not.toContain(KEY)
  })

  it('hides it when the narrative stream is refused', async () => {
    const { error, requests, savedDetail } = await failedTurn((request) =>
      isEmbed(request)
        ? embeddings(request)
        : refusal(401, { message: `Incorrect API key provided: ${KEY}.` }),
    )

    expect(requests.at(-1)?.body).toMatchObject({ model: 'narrative-model', stream: true })
    const detail = 'APICallError: Incorrect API key provided: ***.'
    expect(error).toMatchObject({ kind: 'provider', reason: 'auth', detail })
    expect(loggedDetail('provider.narrative_stream_failed', 'detail')).toBe(detail)
    expect(loggedDetail('pipeline.phase_failed')).toBe(detail)
    expect(savedDetail).toBe(`auth: ${detail}`)
    expect(heldAndSaved()).not.toContain(KEY)
  })

  it('hides it when the narrative is refused as over the context window', async () => {
    const { error, savedDetail } = await failedTurn((request) =>
      isEmbed(request)
        ? embeddings(request)
        : refusal(400, {
            code: 'context_length_exceeded',
            message: `Key ${KEY}: maximum context length is 8192 tokens`,
          }),
    )

    const detail = 'Key ***: maximum context length is 8192 tokens'
    expect(error).toMatchObject({ kind: 'context-window', detectedBy: 'provider', detail })
    expect(loggedDetail('provider.context_window', 'detail')).toBe(detail)
    expect(loggedDetail('pipeline.phase_failed')).toContain(detail)
    expect(savedDetail).toContain(detail)
    expect(heldAndSaved()).not.toContain(KEY)
  })

  // The turn stands, so its reply's state report and delta keep the text for good.
  it("hides it when a completed turn's fallback classifier is refused", async () => {
    const server = recordingFetch((request) => {
      if (isEmbed(request)) return embeddings(request)
      return request.body.stream === true
        ? sseReply(['The gate swings open.'])
        : refusal(401, { message: `Incorrect API key provided: ${KEY}.` })
    })
    vi.stubGlobal('fetch', server.fetch)

    expect(expectRan(await submitTurn(BRANCH, SUBMISSION, ctx)).outcome).toBe('completed')

    const [reply] = await ctx.db
      .select()
      .from(storyEntries)
      .where(eq(storyEntries.kind, 'ai_reply'))
    expect(reply?.metadata?.stateReport?.failedFields).toEqual([
      {
        field: 'classifier',
        detail: 'classifier call failed: APICallError: Incorrect API key provided: ***.',
      },
    ])
    expect(loggedDetail('classifier.piggyback_fallback_failed')).toBe(
      'APICallError: Incorrect API key provided: ***.',
    )
    expect(heldAndSaved()).not.toContain(KEY)
  })
})
