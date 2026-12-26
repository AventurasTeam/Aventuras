import type { LanguageModelUsage } from 'ai'
import { eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest'

import {
  __resetRegistrationGuard,
  __resetRegistry,
  onLogRewritten,
  setUiLanguage,
} from '@/lib/actions'
import {
  __resetBranchWriteLocks,
  withBranchWriteShared,
} from '@/lib/actions/delta/branch-write-lock'
import { deferFetch, jsonResponse, stubFetch } from '@/lib/ai/__tests__/fetch-stubs'
import { __resetTruncationCheck, checkInputTokens } from '@/lib/ai/truncation-check'
import { PERIODIC_CLASSIFIER_KIND } from '@/lib/classifier'
import {
  APP_SETTINGS_DEFAULTS,
  APP_SETTINGS_SINGLETON_ID,
  appSettings,
  branches,
  DEFAULT_NARRATIVE_PROFILE_ID,
  deltas,
  happenings,
  pipelineRuns,
  type ProviderInstance,
  stories,
  storyEntries,
} from '@/lib/db'
import { createTestDb } from '@/lib/db/__tests__/test-db'
import {
  __resetDiagnosticsGate,
  clearBuffers,
  getDiagnosticsSnapshot,
  isDiagnosticsEnabled,
} from '@/lib/diagnostics'
import {
  __addTestUiLanguage,
  __resetUiLanguages,
  appliedUiLanguage,
  i18n,
  type UiLanguage,
} from '@/lib/i18n'
import {
  __resetRegistry as __resetPipelineRegistry,
  __resetRunTimeEmbeddingProbe,
  CHAPTER_CLOSE_KIND,
  getPipeline,
  __runTimeEmbeddingProbeConfigured,
} from '@/lib/pipeline'
import {
  __resetClassifierEmbedder,
  classifierEmbedder,
} from '@/lib/pipeline/definitions/description-embedder'
import { runTimeEmbeddingProbe } from '@/lib/pipeline/definitions/run-time-embedding-probe'
import {
  __resetDeltaActionPort,
  holdBranchWriteExclusive,
  releaseBranchWriteExclusive,
} from '@/lib/pipeline/runtime/action-port'
import {
  appSettingsStore,
  recoveryReportStore,
  rehydrateAppSettings,
  resetAllStores,
} from '@/lib/stores'
import { toastStore, type ToastItem } from '@/lib/toast'

import {
  __resetCatalogRefreshGuard,
  __resetCrashRecoveryGuard,
  type BootOptions,
  ensureDeltaActionPort,
  ensureTruncationNotice,
  runBootstrap,
  setTruncationSetWindowHandler,
  type TruncationSetWindowHandler,
} from './bootstrap'

const { probeEmbeddingDimAtRunTimeMock, embedClassifierDescriptionsMock } = vi.hoisted(() => ({
  probeEmbeddingDimAtRunTimeMock: vi.fn(async () => ({ ok: true as const, dim: 384, ms: 1 })),
  embedClassifierDescriptionsMock: vi.fn(async () => ({ vectors: [], dim: 0 })),
}))

// Only the run-time probe's wiring calls it, and nothing here probes a real endpoint.
vi.mock('@/lib/actions', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  probeEmbeddingDimAtRunTime: probeEmbeddingDimAtRunTimeMock,
}))

// Called through what boot wired: with no story open, the real one and the unwired default both
// answer with empty vectors, so an answer would prove nothing.
vi.mock('@/lib/embedder-swap', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  embedClassifierDescriptions: embedClassifierDescriptionsMock,
}))

let ctx: {
  db: Awaited<ReturnType<typeof createTestDb>>['db']
  runInTransaction: Awaited<ReturnType<typeof createTestDb>>['runInTransaction']
  sqlite: Awaited<ReturnType<typeof createTestDb>>['sqlite']
}

beforeEach(async () => {
  const t = await createTestDb()
  ctx = { db: t.db, runInTransaction: t.runInTransaction, sqlite: t.sqlite }
  __resetDiagnosticsGate()
  __resetCrashRecoveryGuard()
  __resetCatalogRefreshGuard()
})
afterEach(() => {
  resetAllStores()
  __resetUiLanguages()
})

const seedRow = (overrides: Record<string, unknown> = {}) =>
  ctx.db
    .insert(appSettings)
    .values({ id: APP_SETTINGS_SINGLETON_ID, ...APP_SETTINGS_DEFAULTS, ...overrides })

const BOOT: BootOptions = { osLanguage: 'en' as UiLanguage }

describe('runBootstrap', () => {
  it('happy path → ok and the store hydrates', async () => {
    await seedRow({ defaultProviderId: 'p1' })
    const r = await runBootstrap(ctx, BOOT)
    expect(r).toEqual({ status: 'ok' })
    expect(appSettingsStore.getAppSettings().defaultProviderId).toBe('p1')
  })

  it('a fresh database boots ok on the inserted defaults', async () => {
    const r = await runBootstrap(ctx, BOOT)
    expect(r).toEqual({ status: 'ok' })
    expect(appSettingsStore.getAppSettings().diagnostics.enabled).toBe(false)
  })

  it('config-corrupt row → config-corrupt', async () => {
    await seedRow({ providers: 'not-an-array' as unknown as [] })
    const r = await runBootstrap(ctx, BOOT)
    expect(r.status).toBe('config-corrupt')
  })

  it('boots a row with no narrative profile to a store holding the unset one', async () => {
    await seedRow({ profiles: [] })

    expect(await runBootstrap(ctx, BOOT)).toEqual({ status: 'ok' })

    const unsetNarrative = {
      id: DEFAULT_NARRATIVE_PROFILE_ID,
      kind: 'narrative',
      name: 'Narrative',
    }
    expect(appSettingsStore.getAppSettings().profiles).toEqual([unsetNarrative])
    const [row] = await ctx.db.select({ profiles: appSettings.profiles }).from(appSettings)
    expect(row.profiles).toStrictEqual([unsetNarrative])
  })

  it('leaves an unparseable profiles column as stored, and the boot reports config-corrupt', async () => {
    await seedRow({ profiles: 'not-an-array' as unknown as [] })
    const storedProfiles = () =>
      ctx.sqlite
        .prepare('SELECT profiles FROM app_settings WHERE id = ?')
        .get(APP_SETTINGS_SINGLETON_ID)
    const before = storedProfiles()

    const r = await runBootstrap(ctx, BOOT)

    expect(r.status).toBe('config-corrupt')
    expect(storedProfiles()).toEqual(before)
  })

  it('diagnostics-only corruption → ok, toggles default off', async () => {
    await seedRow({
      diagnostics: { enabled: 'yes' } as unknown as typeof APP_SETTINGS_DEFAULTS.diagnostics,
    })
    const r = await runBootstrap(ctx, BOOT)
    expect(r).toEqual({ status: 'ok' })
    expect(appSettingsStore.getAppSettings().diagnostics.enabled).toBe(false)
  })

  it('runs crash recovery during bootstrap (clean orphan deleted)', async () => {
    await seedRow()
    await ctx.db.insert(pipelineRuns).values({
      runId: 'r1',
      kind: 'smoke',
      actionId: 'a1',
      storyId: null,
      startedAt: 1,
      finishedAt: null,
      outcome: null,
    })
    await runBootstrap(ctx, BOOT)
    const rows = await ctx.db.select().from(pipelineRuns).where(eq(pipelineRuns.runId, 'r1'))
    expect(rows).toHaveLength(0)
    expect(recoveryReportStore.getSnapshot().pendingRecoveryReport).toBeNull()
  })

  describe('a second boot in the same runtime', () => {
    const orphan = (runId: string) =>
      ctx.db.insert(pipelineRuns).values({
        runId,
        kind: 'smoke',
        actionId: `a-${runId}`,
        storyId: null,
        startedAt: 1,
        finishedAt: null,
        outcome: null,
      })
    const markers = async () => (await ctx.db.select().from(pipelineRuns)).map((r) => r.runId)

    it('leaves a run this process started unfinished alone', async () => {
      await seedRow()
      await runBootstrap(ctx, BOOT)
      await orphan('live')

      expect(await runBootstrap(ctx, BOOT)).toEqual({ status: 'ok' })

      expect(await markers()).toEqual(['live'])
    })

    it('waits on the first boot’s recovery when the two race', async () => {
      await seedRow()
      await orphan('crashed')

      const first = runBootstrap(ctx, BOOT)
      await runBootstrap(ctx, BOOT)

      expect(await markers()).toEqual([])
      await first
    })
  })

  it('recovery failure does not block boot (still hydrates)', async () => {
    await seedRow()
    ctx.sqlite.exec('DROP TABLE pipeline_runs')
    const r = await runBootstrap(ctx, BOOT)
    expect(r).toEqual({ status: 'ok' })
    // No orphan was read, so the report can't say none exist.
    expect(recoveryReportStore.getSnapshot().pendingRecoveryReport).toEqual({
      reversed: [],
      failures: [],
      heldStoryIds: [],
      passFailed: true,
    })
  })

  it('a per-orphan reversal failure does not block boot, and is reported', async () => {
    await seedRow()
    await ctx.db.insert(stories).values({ id: 's1', title: 'T', createdAt: 1, updatedAt: 1 })
    await ctx.db.insert(branches).values({ id: 'b1', storyId: 's1', name: 'm', createdAt: 1 })
    await ctx.db.insert(pipelineRuns).values({
      runId: 'r-failed',
      kind: 'per-turn',
      actionId: 'a-failed',
      storyId: 's1',
      startedAt: 1,
      finishedAt: null,
      outcome: null,
    })
    await ctx.db.insert(deltas).values({
      id: 'd-failed',
      branchId: 'b1',
      entryId: null,
      actionId: 'a-failed',
      logPosition: 1,
      source: 'ai_classifier',
      targetTable: 'not_registered' as never,
      targetId: 'missing',
      op: 'create',
      undoPayload: null,
      encodingVersion: 1,
      createdAt: 1,
    })

    const r = await runBootstrap(ctx, BOOT)

    expect(r).toEqual({ status: 'ok' })
    // The orphan's writes are still on disk, so the user is told rather than left
    // with a silently degraded story.
    const published = recoveryReportStore.getSnapshot().pendingRecoveryReport
    expect(published?.reversed).toEqual([])
    expect(published?.failures).toMatchObject([{ runId: 'r-failed', storyId: 's1' }])
  })

  it("holds a branch on its pass's failed orphan, not on a turn's", async () => {
    await seedRow()
    await ctx.db.insert(stories).values({ id: 's1', title: 'T', createdAt: 1, updatedAt: 1 })
    await ctx.db.insert(stories).values({ id: 's2', title: 'U', createdAt: 1, updatedAt: 1 })
    const running = {
      state: 'running' as const,
      lastSuccessAt: null,
      lastError: null,
      processedThrough: 2,
    }
    for (const [branchId, kind, storyId] of [
      ['b-pass', PERIODIC_CLASSIFIER_KIND, 's1'],
      ['b-turn', 'per-turn', 's2'],
    ] as const) {
      await ctx.db.insert(branches).values({
        id: branchId,
        storyId,
        name: branchId,
        createdAt: 1,
        classifierStatus: running,
      })
      await ctx.db.insert(pipelineRuns).values({
        runId: `r-${branchId}`,
        kind,
        actionId: `a-${branchId}`,
        storyId,
        startedAt: 1,
        finishedAt: null,
        outcome: null,
      })
      // An unregistered target table fails the reversal, so the orphan's write survives.
      await ctx.db.insert(deltas).values({
        id: `d-${branchId}`,
        branchId,
        entryId: null,
        actionId: `a-${branchId}`,
        logPosition: 1,
        source: 'ai_classifier',
        targetTable: 'not_registered' as never,
        targetId: 'missing',
        op: 'create',
        undoPayload: null,
        encodingVersion: 1,
        createdAt: 1,
      })
    }

    await runBootstrap(ctx, BOOT)

    const status = async (branchId: string) =>
      (
        await ctx.db
          .select({ status: branches.classifierStatus })
          .from(branches)
          .where(eq(branches.id, branchId))
      )[0]?.status
    expect(await status('b-pass')).toEqual(running)
    expect(await status('b-turn')).toEqual({ ...running, state: 'idle' })
    expect(recoveryReportStore.getSnapshot().pendingRecoveryReport?.heldStoryIds).toEqual(['s1'])
  })

  // The copy promises a stop only where one exists: a pass orphan whose branch had already left
  // `running` (it wrote its outcome before the crash) holds nothing.
  it('reports no hold for a pass failure whose branch is not running', async () => {
    await seedRow()
    await ctx.db.insert(stories).values({ id: 's1', title: 'T', createdAt: 1, updatedAt: 1 })
    await ctx.db.insert(branches).values({
      id: 'b1',
      storyId: 's1',
      name: 'm',
      createdAt: 1,
      classifierStatus: { state: 'idle', lastSuccessAt: 5, lastError: null, processedThrough: 2 },
    })
    await ctx.db.insert(pipelineRuns).values({
      runId: 'r-pass',
      kind: PERIODIC_CLASSIFIER_KIND,
      actionId: 'a-pass',
      storyId: 's1',
      startedAt: 1,
      finishedAt: null,
      outcome: null,
    })
    await ctx.db.insert(deltas).values({
      id: 'd-pass',
      branchId: 'b1',
      entryId: null,
      actionId: 'a-pass',
      logPosition: 1,
      source: 'ai_classifier',
      targetTable: 'not_registered' as never,
      targetId: 'missing',
      op: 'create',
      undoPayload: null,
      encodingVersion: 1,
      createdAt: 1,
    })

    await runBootstrap(ctx, BOOT)

    const published = recoveryReportStore.getSnapshot().pendingRecoveryReport
    expect(published?.failures).toMatchObject([{ kind: PERIODIC_CLASSIFIER_KIND, storyId: 's1' }])
    expect(published?.heldStoryIds).toEqual([])
  })

  // With no report the reset never runs, so every running branch stays held: say so.
  it('reports the held stories when recovery itself fails', async () => {
    await seedRow()
    await ctx.db.insert(stories).values({ id: 's1', title: 'T', createdAt: 1, updatedAt: 1 })
    await ctx.db.insert(branches).values({
      id: 'b1',
      storyId: 's1',
      name: 'm',
      createdAt: 1,
      classifierStatus: {
        state: 'running',
        lastSuccessAt: null,
        lastError: null,
        processedThrough: 0,
      },
    })
    ctx.sqlite.exec('DROP TABLE pipeline_runs')

    expect(await runBootstrap(ctx, BOOT)).toEqual({ status: 'ok' })

    expect(recoveryReportStore.getSnapshot().pendingRecoveryReport).toEqual({
      reversed: [],
      failures: [],
      heldStoryIds: ['s1'],
      passFailed: true,
    })
  })

  // An unread hold counts as one: an empty list would let the title claim the story recovered.
  it('publishes the hold as unread when it cannot be read', async () => {
    await seedRow()
    await ctx.db.insert(stories).values({ id: 's1', title: 'T', createdAt: 1, updatedAt: 1 })
    await ctx.db.insert(branches).values({ id: 'b1', storyId: 's1', name: 'm', createdAt: 1 })
    // json_extract throws on it, failing the read.
    ctx.sqlite.exec(`UPDATE branches SET classifier_status = '{not json' WHERE id = 'b1'`)
    // A turn orphan whose reversal fails, so there is a report to publish.
    await ctx.db.insert(pipelineRuns).values({
      runId: 'r-failed',
      kind: 'per-turn',
      actionId: 'a-failed',
      storyId: 's1',
      startedAt: 1,
      finishedAt: null,
      outcome: null,
    })
    await ctx.db.insert(deltas).values({
      id: 'd-failed',
      branchId: 'b1',
      entryId: null,
      actionId: 'a-failed',
      logPosition: 1,
      source: 'ai_classifier',
      targetTable: 'not_registered' as never,
      targetId: 'missing',
      op: 'create',
      undoPayload: null,
      encodingVersion: 1,
      createdAt: 1,
    })

    expect(await runBootstrap(ctx, BOOT)).toEqual({ status: 'ok' })

    const published = recoveryReportStore.getSnapshot().pendingRecoveryReport
    expect(published?.failures).toMatchObject([{ runId: 'r-failed', storyId: 's1' }])
    expect(published?.heldStoryIds).toBeNull()
  })

  // Guards the load-bearing registerAllDomains()-before-recovery order. Simulate a
  // cold boot (empty registry): runBootstrap's own registration must repopulate it
  // before reverse-replay, else recovery throws unknown target_table and the dirty
  // orphan's create-delta never reverses. A reorder of those two lines fails here.
  it('registers domains before recovery so a dirty orphan reverses from a cold registry', async () => {
    __resetRegistry()
    __resetRegistrationGuard()

    await seedRow()
    await ctx.db.insert(stories).values({ id: 's1', title: 'T', createdAt: 1, updatedAt: 1 })
    await ctx.db.insert(branches).values({ id: 'b1', storyId: 's1', name: 'm', createdAt: 1 })
    await ctx.db.insert(storyEntries).values({
      id: 'e1',
      branchId: 'b1',
      position: 1,
      kind: 'ai_reply',
      content: 'x',
      createdAt: 1,
    })
    await ctx.db.insert(pipelineRuns).values({
      runId: 'r1',
      kind: 'smoke',
      actionId: 'act1',
      storyId: 's1',
      startedAt: 1,
      finishedAt: null,
      outcome: null,
    })
    await ctx.db.insert(deltas).values({
      id: 'd1',
      branchId: 'b1',
      entryId: 'e1',
      actionId: 'act1',
      logPosition: 1,
      source: 'ai_classifier',
      targetTable: 'story_entries',
      targetId: 'e1',
      op: 'create',
      undoPayload: null,
      encodingVersion: 1,
      createdAt: 1,
    })

    await runBootstrap(ctx, BOOT)

    expect((await ctx.db.select().from(storyEntries).where(eq(storyEntries.id, 'e1'))).length).toBe(
      0,
    )
    const [run] = await ctx.db.select().from(pipelineRuns).where(eq(pipelineRuns.runId, 'r1'))
    expect(run.outcome).toBe('recovered')
    expect(recoveryReportStore.getSnapshot().pendingRecoveryReport?.reversed).toMatchObject([
      { runId: 'r1', storyId: 's1', deltas: 1 },
    ])
  })

  it("wires the classifier embedder, handing it the run's action id, and registers the pass", async () => {
    __resetClassifierEmbedder()
    __resetPipelineRegistry()
    await seedRow()

    await runBootstrap(ctx, BOOT)

    const { signal } = new AbortController()
    await classifierEmbedder('act_run')(['a knight'], signal)
    expect(embedClassifierDescriptionsMock).toHaveBeenCalledExactlyOnceWith(
      ['a knight'],
      signal,
      'act_run',
    )
    expect(getPipeline(PERIODIC_CLASSIFIER_KIND).kind).toBe(PERIODIC_CLASSIFIER_KIND)
  })

  it("wires the run-time embedding probe, handing it the run's action id", async () => {
    __resetRunTimeEmbeddingProbe()
    await seedRow()

    await runBootstrap(ctx, BOOT)

    expect(__runTimeEmbeddingProbeConfigured()).toBe(true)
    const provider: ProviderInstance = {
      id: 'prov-1',
      type: 'openai-compatible',
      displayName: 'Local',
      apiKey: 'k',
      endpoint: 'http://localhost:1234/v1',
      favoriteModelIds: [],
    }
    const signal = new AbortController().signal
    await runTimeEmbeddingProbe()(provider, 'embed-1', signal, 'act_run')
    expect(probeEmbeddingDimAtRunTimeMock).toHaveBeenCalledWith(
      { provider, modelId: 'embed-1', signal, actionId: 'act_run' },
      ctx,
    )
  })

  it('registers the chapter close', async () => {
    __resetPipelineRegistry()
    await seedRow()

    await runBootstrap(ctx, BOOT)

    expect(getPipeline(CHAPTER_CLOSE_KIND).kind).toBe('chapter-close')
  })

  it('reverses an orphaned pass at boot and hands its branch back to the cadence', async () => {
    await seedRow()
    await ctx.db.insert(stories).values({ id: 's1', title: 'T', createdAt: 1, updatedAt: 1 })
    await ctx.db.insert(branches).values({
      id: 'b1',
      storyId: 's1',
      name: 'm',
      createdAt: 1,
      classifierStatus: {
        state: 'running',
        lastSuccessAt: null,
        lastError: null,
        processedThrough: 2,
      },
    })
    await ctx.db.insert(happenings).values({
      id: 'hap_orphan',
      branchId: 'b1',
      title: 'landed before the crash',
      commonKnowledge: 0,
      createdAt: 1,
      updatedAt: 1,
    })
    await ctx.db.insert(pipelineRuns).values({
      runId: 'r_pass',
      kind: PERIODIC_CLASSIFIER_KIND,
      actionId: 'act_pass',
      storyId: 's1',
      startedAt: 1,
      finishedAt: null,
      outcome: null,
    })
    await ctx.db.insert(deltas).values({
      id: 'd_pass',
      branchId: 'b1',
      entryId: null,
      actionId: 'act_pass',
      logPosition: 1,
      source: 'periodic_classifier',
      targetTable: 'happenings',
      targetId: 'hap_orphan',
      op: 'create',
      undoPayload: null,
      encodingVersion: 1,
      createdAt: 1,
    })

    expect(await runBootstrap(ctx, BOOT)).toEqual({ status: 'ok' })

    expect(await ctx.db.select().from(happenings)).toEqual([])
    const [marker] = await ctx.db
      .select()
      .from(pipelineRuns)
      .where(eq(pipelineRuns.runId, 'r_pass'))
    expect(marker.outcome).toBe('recovered')
    const [branch] = await ctx.db
      .select({ status: branches.classifierStatus })
      .from(branches)
      .where(eq(branches.id, 'b1'))
    expect(branch.status).toMatchObject({ state: 'idle', processedThrough: 2 })
  })
})

describe('the launch catalog refresh', () => {
  const PROVIDER = {
    id: 'prov_boot',
    type: 'openai-compatible' as const,
    displayName: 'Boot',
    apiKey: 'sk-boot-key',
    endpoint: 'http://llm.test/v1',
    favoriteModelIds: [],
  }

  // A macrotask: every microtask a started refresh needs to reach fetch has run by then.
  const settle = () => new Promise<void>((resolve) => setTimeout(resolve, 10))
  const storedModels = () =>
    appSettingsStore.getAppSettings().providers.find((p) => p.id === PROVIDER.id)?.cachedModels

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('starts after a clean hydrate, and boot resolves while its fetch is pending', async () => {
    await seedRow({ providers: [PROVIDER] })
    const pending = deferFetch()

    const boot = runBootstrap(ctx, BOOT)
    await vi.waitFor(() => expect(pending).toHaveLength(1))
    expect(await Promise.race([boot, settle().then(() => 'still booting')])).toEqual({
      status: 'ok',
    })
    expect(pending[0].request.url).toBe('http://llm.test/v1/models')

    pending[0].answer(jsonResponse({ data: [{ id: 'm-1' }] }))
    await vi.waitFor(() => expect(storedModels()).toEqual([{ id: 'm-1', listed: true }]))
  })

  it('starts none after a config-corrupt hydrate, though the store still holds a provider', async () => {
    await seedRow({ providers: [PROVIDER] })
    expect(await rehydrateAppSettings(ctx.db)).toEqual({ status: 'ok' })
    await ctx.db
      .update(appSettings)
      .set({ providers: 'not-an-array' as unknown as [] })
      .where(eq(appSettings.id, APP_SETTINGS_SINGLETON_ID))
    const requests = stubFetch(async () => jsonResponse({ data: [] }))

    expect((await runBootstrap(ctx, BOOT)).status).toBe('config-corrupt')
    await settle()

    expect(appSettingsStore.getAppSettings().providers.map((p) => p.id)).toEqual([PROVIDER.id])
    expect(requests).toHaveLength(0)
  })

  it('sends no second request on a second boot in the same runtime', async () => {
    await seedRow({ providers: [PROVIDER] })
    const requests = stubFetch(async () => jsonResponse({ data: [{ id: 'm-1' }] }))

    await runBootstrap(ctx, BOOT)
    await vi.waitFor(() => expect(storedModels()).toEqual([{ id: 'm-1', listed: true }]))
    await runBootstrap(ctx, BOOT)
    await settle()

    expect(requests).toHaveLength(1)
  })

  it('logs a rejected launch fetch as a warning, recorded with debug logging off', async () => {
    clearBuffers()
    // runBootstrap's gate reads the stored toggle, so the row turns diagnostics on.
    await seedRow({
      providers: [PROVIDER],
      diagnostics: { enabled: true, debug_level_enabled: false },
    })
    stubFetch(() => Promise.reject(new TypeError('Failed to fetch')))

    expect(await runBootstrap(ctx, BOOT)).toEqual({ status: 'ok' })

    await vi.waitFor(() =>
      expect(
        getDiagnosticsSnapshot()
          .logEntries.filter((entry) => entry.kind === 'provider.catalog_refresh_failed')
          .map((entry) => entry.fields),
      ).toEqual([{ providerId: PROVIDER.id, type: 'openai-compatible', kind: 'network' }]),
    )
  })
})

// Every pipeline test configures its own port, so only this pins the production wiring.
describe('ensureDeltaActionPort', () => {
  // The lock advances over microtasks; a macrotask hop runs every queued continuation.
  const flush = () => new Promise<void>((resolve) => setTimeout(resolve, 0))

  beforeEach(() => {
    __resetDeltaActionPort()
    __resetBranchWriteLocks()
  })
  afterEach(() => {
    __resetDeltaActionPort()
    __resetBranchWriteLocks()
  })

  it("wires the lock's exclusive hold: a shared write waits until it is released", async () => {
    ensureDeltaActionPort()
    await holdBranchWriteExclusive('b1', 'act_run')
    const run = vi.fn(async () => {})
    const write = withBranchWriteShared('b1', 'act_user', run)
    await flush()
    expect(run).not.toHaveBeenCalled()

    releaseBranchWriteExclusive('b1', 'act_run')
    await flush()
    // Checked before awaiting, so a release that frees nothing fails here, not by timeout.
    expect(run).toHaveBeenCalledOnce()
    await write
  })
})

// Every lib/ai test sets its own sink or none, so only this pins the production wiring.
describe('ensureTruncationNotice', () => {
  const UNDER_REPORTED: LanguageModelUsage = {
    inputTokens: 1_234,
    inputTokenDetails: {
      noCacheTokens: 1_234,
      cacheReadTokens: undefined,
      cacheWriteTokens: undefined,
    },
    outputTokens: 50,
    outputTokenDetails: { textTokens: 50, reasoningTokens: undefined },
    totalTokens: 1_284,
  }
  // 1,234 / 12,345 is well under the 0.5 ratio: the server likely dropped part of the prompt.
  const CALL = {
    usage: UNDER_REPORTED,
    estimate: 12_345,
    providerId: 'prov_local',
    modelId: 'qwen2.5-coder:32b',
    providerType: 'openai-compatible' as const,
  }
  // No endpoint: runBootstrap's launch refresh skips it rather than fetching.
  const PROVIDER: ProviderInstance = {
    id: 'prov_local',
    type: 'openai-compatible',
    displayName: 'Local (test)',
    apiKey: '',
    favoriteModelIds: [],
  }
  const WARNING_ON_PROVIDER =
    'qwen2.5-coder:32b on Local (test) may have dropped part of the prompt: it counted 1,234 tokens where about 12,400 were sent. Set its context window.'
  const WARNING_MODEL_ALONE =
    'qwen2.5-coder:32b may have dropped part of the prompt: it counted 1,234 tokens where about 12,400 were sent. Set its context window.'

  function shownToasts(): ToastItem[] {
    let shown: ToastItem[] = []
    const unsubscribe = toastStore.subscribe((items) => {
      shown = items
    })
    unsubscribe()
    return shown
  }

  async function storeProviders(providers: ProviderInstance[]): Promise<void> {
    await seedRow({ providers })
    expect(await rehydrateAppSettings(ctx.db)).toEqual({ status: 'ok' })
  }

  beforeEach(() => {
    __resetTruncationCheck()
    toastStore.__reset()
    setTruncationSetWindowHandler(null)
  })
  afterEach(() => {
    __resetTruncationCheck()
    toastStore.__reset()
    setTruncationSetWindowHandler(null)
  })

  it('names the provider as the store holds it when the notice fires, with no action and no handler', async () => {
    ensureTruncationNotice()
    await storeProviders([PROVIDER])
    checkInputTokens(CALL)
    expect(shownToasts()).toEqual([
      { id: expect.any(String), severity: 'warning', message: WARNING_ON_PROVIDER },
    ])
  })

  it('names the provider without the padding its stored name carries', async () => {
    ensureTruncationNotice()
    await storeProviders([{ ...PROVIDER, displayName: '  Local (test) ' }])
    checkInputTokens(CALL)
    expect(shownToasts()).toEqual([
      { id: expect.any(String), severity: 'warning', message: WARNING_ON_PROVIDER },
    ])
  })

  it.each<[string, ProviderInstance[]]>([
    ['a provider the settings no longer hold', []],
    ['a blank display name', [{ ...PROVIDER, displayName: '   ' }]],
  ])('names the model alone for %s', async (_, providers) => {
    await storeProviders(providers)
    ensureTruncationNotice()
    checkInputTokens(CALL)
    expect(shownToasts()).toEqual([
      { id: expect.any(String), severity: 'warning', message: WARNING_MODEL_ALONE },
    ])
  })

  it('carries Set window, which calls the registered handler with the provider and model', async () => {
    const handler = vi.fn<TruncationSetWindowHandler>()
    setTruncationSetWindowHandler(handler)
    await storeProviders([PROVIDER])
    ensureTruncationNotice()
    checkInputTokens(CALL)

    const [shown] = shownToasts()
    expect(shown).toEqual({
      id: expect.any(String),
      severity: 'warning',
      message: WARNING_ON_PROVIDER,
      action: { label: 'Set window', onPress: expect.any(Function) },
    })
    expect(handler).not.toHaveBeenCalled()
    shown.action?.onPress()
    expect(handler).toHaveBeenCalledExactlyOnceWith({
      providerId: 'prov_local',
      modelId: 'qwen2.5-coder:32b',
    })
  })

  // The app root can register its handler after a boot re-run set the sink up.
  it('reads the handler when the notice fires, so one registered after its setup still acts', () => {
    ensureTruncationNotice()
    const handler = vi.fn<TruncationSetWindowHandler>()
    setTruncationSetWindowHandler(handler)
    checkInputTokens(CALL)

    const [shown] = shownToasts()
    expect(shown).toEqual({
      id: expect.any(String),
      severity: 'warning',
      message: WARNING_MODEL_ALONE,
      action: { label: 'Set window', onPress: expect.any(Function) },
    })
    shown.action?.onPress()
    expect(handler).toHaveBeenCalledExactlyOnceWith({
      providerId: 'prov_local',
      modelId: 'qwen2.5-coder:32b',
    })
  })

  it('keeps Set window for a provider the settings no longer hold, naming the model alone', async () => {
    const handler = vi.fn<TruncationSetWindowHandler>()
    setTruncationSetWindowHandler(handler)
    await storeProviders([])
    ensureTruncationNotice()
    checkInputTokens(CALL)

    const [shown] = shownToasts()
    expect(shown).toEqual({
      id: expect.any(String),
      severity: 'warning',
      message: WARNING_MODEL_ALONE,
      action: { label: 'Set window', onPress: expect.any(Function) },
    })
    shown.action?.onPress()
    expect(handler).toHaveBeenCalledExactlyOnceWith({
      providerId: 'prov_local',
      modelId: 'qwen2.5-coder:32b',
    })
  })

  it('carries no action once the handler is cleared', () => {
    setTruncationSetWindowHandler(vi.fn<TruncationSetWindowHandler>())
    setTruncationSetWindowHandler(null)
    ensureTruncationNotice()
    checkInputTokens(CALL)
    expect(shownToasts()).toEqual([
      { id: expect.any(String), severity: 'warning', message: WARNING_MODEL_ALONE },
    ])
  })

  it('replaces its sink on a boot re-run rather than adding a second', () => {
    ensureTruncationNotice()
    ensureTruncationNotice()
    checkInputTokens(CALL)
    expect(shownToasts()).toHaveLength(1)
  })

  it('is wired by runBootstrap, naming the provider the boot loaded', async () => {
    await seedRow({ providers: [PROVIDER] })
    await runBootstrap(ctx, BOOT)
    checkInputTokens(CALL)
    expect(shownToasts().map((item) => item.message)).toEqual([WARNING_ON_PROVIDER])
  })
})

describe('the diagnostics gate runBootstrap configures', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('reads off with the stored flag off outside a dev build', async () => {
    await seedRow()
    await runBootstrap(ctx, BOOT)
    expect(appSettingsStore.getAppSettings().diagnostics.enabled).toBe(false)
    expect(isDiagnosticsEnabled()).toBe(false)
  })

  it('a dev build forces it on with the stored flag off', async () => {
    vi.stubGlobal('__DEV__', true)
    await seedRow()
    await runBootstrap(ctx, BOOT)
    expect(appSettingsStore.getAppSettings().diagnostics.enabled).toBe(false)
    expect(isDiagnosticsEnabled()).toBe(true)
  })
})

// generation-pipeline.md → Recovery-failure policy: recovery runs before the first load, so its
// entries wait for the stored toggle, or production, whose gate reads off until then, drops them.
describe("crash recovery's logs", () => {
  const CAPTURE_ON = { diagnostics: { enabled: true, debug_level_enabled: false } }
  const recordedKinds = () => getDiagnosticsSnapshot().logEntries.map((entry) => entry.kind)

  async function seedFailedTurnOrphan(): Promise<void> {
    await ctx.db.insert(stories).values({ id: 's1', title: 'T', createdAt: 1, updatedAt: 1 })
    await ctx.db.insert(branches).values({ id: 'b1', storyId: 's1', name: 'm', createdAt: 1 })
    await ctx.db.insert(pipelineRuns).values({
      runId: 'r-failed',
      kind: 'per-turn',
      actionId: 'a-failed',
      storyId: 's1',
      startedAt: 1,
      finishedAt: null,
      outcome: null,
    })
    await ctx.db.insert(deltas).values({
      id: 'd-failed',
      branchId: 'b1',
      entryId: null,
      actionId: 'a-failed',
      logPosition: 1,
      source: 'ai_classifier',
      targetTable: 'not_registered' as never,
      targetId: 'missing',
      op: 'create',
      undoPayload: null,
      encodingVersion: 1,
      createdAt: 1,
    })
  }

  beforeEach(() => {
    clearBuffers()
  })

  it('records a failed pass once the stored toggle has loaded on', async () => {
    await seedRow(CAPTURE_ON)
    ctx.sqlite.exec('DROP TABLE pipeline_runs')

    expect(await runBootstrap(ctx, BOOT)).toEqual({ status: 'ok' })

    expect(recordedKinds()).toContain('bootstrap.recovery_failed')
  })

  it("records an orphan's failed reversal, with its run", async () => {
    await seedRow(CAPTURE_ON)
    await seedFailedTurnOrphan()

    expect(await runBootstrap(ctx, BOOT)).toEqual({ status: 'ok' })

    const failed = getDiagnosticsSnapshot().logEntries.find(
      (entry) => entry.kind === 'pipeline.recovery_failed',
    )
    expect(failed).toMatchObject({ level: 'error', fields: { runId: 'r-failed' } })
  })

  it('records a failed classifier reset and a failed hold read', async () => {
    await seedRow(CAPTURE_ON)
    await seedFailedTurnOrphan()
    // json_extract throws on it, failing both the reset and the read.
    ctx.sqlite.exec(`UPDATE branches SET classifier_status = '{not json' WHERE id = 'b1'`)

    expect(await runBootstrap(ctx, BOOT)).toEqual({ status: 'ok' })

    expect(recordedKinds()).toEqual(
      expect.arrayContaining([
        'bootstrap.classifier_running_reset_failed',
        'bootstrap.classifier_hold_read_failed',
      ]),
    )
  })

  // Reverse-replay logs through the global logger, so the hold reaches entries no caller passes on.
  it("records reverse-replay's own entries and the reversal's debug line", async () => {
    await seedRow({ diagnostics: { enabled: true, debug_level_enabled: true } })
    await ctx.db.insert(stories).values({ id: 's1', title: 'T', createdAt: 1, updatedAt: 1 })
    await ctx.db.insert(branches).values({ id: 'b1', storyId: 's1', name: 'm', createdAt: 1 })
    await ctx.db.insert(storyEntries).values({
      id: 'e1',
      branchId: 'b1',
      position: 1,
      kind: 'ai_reply',
      content: 'x',
      createdAt: 1,
    })
    await ctx.db.insert(pipelineRuns).values({
      runId: 'r1',
      kind: 'smoke',
      actionId: 'act1',
      storyId: 's1',
      startedAt: 1,
      finishedAt: null,
      outcome: null,
    })
    await ctx.db.insert(deltas).values({
      id: 'd1',
      branchId: 'b1',
      entryId: 'e1',
      actionId: 'act1',
      logPosition: 1,
      source: 'ai_classifier',
      targetTable: 'story_entries',
      targetId: 'e1',
      op: 'create',
      undoPayload: null,
      encodingVersion: 1,
      createdAt: 1,
    })
    const unregister = onLogRewritten(() => {
      throw new Error('listener broke')
    })
    onTestFinished(unregister)

    expect(await runBootstrap(ctx, BOOT)).toEqual({ status: 'ok' })

    expect(recordedKinds()).toEqual(
      expect.arrayContaining(['action_layer.log_rewritten_listener_failed', 'pipeline.recovered']),
    )
  })

  it('records none of them with the stored toggle off', async () => {
    await seedRow()
    ctx.sqlite.exec('DROP TABLE pipeline_runs')

    expect(await runBootstrap(ctx, BOOT)).toEqual({ status: 'ok' })

    expect(recordedKinds()).not.toContain('bootstrap.recovery_failed')
  })
})

describe('the settings row at boot', () => {
  const storedLanguage = async () =>
    (await ctx.db.select({ uiLanguage: appSettings.uiLanguage }).from(appSettings))[0]?.uiLanguage

  // `xx` is no bundle's code: it reads back only if the insert landed before the first load.
  it('inserts a missing row with the OS language, which the first load reads', async () => {
    expect(await runBootstrap(ctx, { osLanguage: 'xx' as UiLanguage })).toEqual({ status: 'ok' })

    expect(await storedLanguage()).toBe('xx')
    expect(appSettingsStore.getAppSettings().uiLanguage).toBe('xx')
  })

  it('leaves the language of a row that exists', async () => {
    await seedRow()

    expect(await runBootstrap(ctx, { osLanguage: 'xx' as UiLanguage })).toEqual({ status: 'ok' })

    expect(await storedLanguage()).toBe('en')
    expect(appSettingsStore.getAppSettings().uiLanguage).toBe('en')
  })

  // A BEFORE INSERT trigger fires even on a conflicting ON CONFLICT DO NOTHING insert.
  const refuseInsert = () =>
    ctx.sqlite.exec(
      `CREATE TRIGGER refuse_settings_insert BEFORE INSERT ON app_settings
       BEGIN SELECT RAISE(ABORT, 'insert refused'); END`,
    )
  const insertFailures = () =>
    getDiagnosticsSnapshot()
      .logEntries.filter((entry) => entry.kind === 'bootstrap.app_settings_insert_failed')
      .map(({ level, fields }) => ({ level, fields }))

  it('boots on when the insert throws over a stored row, and logs the failure once', async () => {
    clearBuffers()
    await seedRow({ diagnostics: { enabled: true, debug_level_enabled: false } })
    refuseInsert()

    expect(await runBootstrap(ctx, BOOT)).toEqual({ status: 'ok' })

    expect(appSettingsStore.getAppSettings().diagnostics.enabled).toBe(true)
    expect(insertFailures()).toEqual([{ level: 'error', fields: { error: expect.any(String) } }])
  })

  // With no row, no settings write sticks, so capture can't be switched on to catch it later.
  it('records a failed insert on a fresh database with capture off', async () => {
    clearBuffers()
    refuseInsert()

    expect(await runBootstrap(ctx, BOOT)).toEqual({ status: 'ok' })

    expect(await ctx.db.select().from(appSettings)).toHaveLength(0)
    expect(isDiagnosticsEnabled()).toBe(false)
    expect(insertFailures()).toEqual([{ level: 'error', fields: { error: expect.any(String) } }])
  })
})

describe('the UI language boot applies', () => {
  beforeEach(() => {
    __addTestUiLanguage('de', { common: { languageName: 'Deutsch' } })
  })

  it('runs in the stored language after a clean boot', async () => {
    await seedRow({ uiLanguage: 'de' })

    expect(await runBootstrap(ctx, { osLanguage: 'en' as UiLanguage })).toEqual({ status: 'ok' })

    expect(i18n.language).toBe('de')
    expect(appliedUiLanguage()).toBe('de')
  })

  it('prefers the stored language to the OS one', async () => {
    await seedRow({ uiLanguage: 'en' })

    await runBootstrap(ctx, { osLanguage: 'de' as UiLanguage })

    expect(i18n.language).toBe('en')
  })

  it('runs a stored code no bundle has in English, not in the OS language', async () => {
    await seedRow({ uiLanguage: 'zz' })

    await runBootstrap(ctx, { osLanguage: 'de' as UiLanguage })

    expect(i18n.language).toBe('en')
    expect(appSettingsStore.getAppSettings().uiLanguage).toBe('zz')
  })

  // R22: a change made in App Settings shows at the next start.
  it('leaves the language as boot applied it when a setting is written after', async () => {
    await seedRow({ uiLanguage: 'de' })
    await runBootstrap(ctx, BOOT)

    await setUiLanguage('en', { db: ctx.db, runInTransaction: ctx.runInTransaction })

    expect(appSettingsStore.getAppSettings().uiLanguage).toBe('en')
    expect(i18n.language).toBe('de')
    expect(appliedUiLanguage()).toBe('de')
  })

  // The settings recovery screen renders on config-corrupt, so it must already be in this language.
  it("stays in the OS language when the row can't be read", async () => {
    await seedRow({ providers: 'not-an-array' as unknown as [] })

    const { status } = await runBootstrap(ctx, { osLanguage: 'de' as UiLanguage })
    expect(status).toBe('config-corrupt')

    expect(i18n.language).toBe('de')
    expect(appliedUiLanguage()).toBe('de')
  })
})
