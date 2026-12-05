import { type DatabaseSync } from 'node:sqlite'

import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from 'vitest'

import { compositeText, type EmbeddedFieldRow, type SqlOp } from '@/lib/db'
import { createTestDb } from '@/lib/db/__tests__/test-db'
import { logger } from '@/lib/diagnostics'

import { installedModel } from './__tests__/installed-fixtures'
import { createDrainController, type DrainDeps } from './drain'
import type { InstalledModelInfo } from './installed'
import type { EmbedderConfig } from './types'

const mocks = vi.hoisted(() => ({ embedLocal: vi.fn() }))
vi.mock('./local/runtime', () => ({ embedLocal: mocks.embedLocal }))

const MINILM = 'Xenova/all-MiniLM-L6-v2'
const cfg: EmbedderConfig = {
  backend: 'local',
  modelId: MINILM,
  dim: 384,
  documentPrefix: '',
  queryPrefix: '',
}

function row(id: string): EmbeddedFieldRow {
  return { kind: 'entity', id, branchId: 'b1', fields: [`Name ${id}`, `Desc ${id}`] }
}

function makeController(over: Partial<DrainDeps> = {}) {
  const runInTransaction = vi.fn(async (_ops: SqlOp[]) => {})
  const embedRows = vi.fn(
    async (_config: EmbedderConfig, _rows: EmbeddedFieldRow[]) => [] as SqlOp[],
  )
  const onDrained = vi.fn()
  const setTimer = vi.fn((fn: () => void, ms: number) => setTimeout(fn, ms))
  const clearTimer = vi.fn((h: unknown) => clearTimeout(h as ReturnType<typeof setTimeout>))
  const deps: DrainDeps = {
    hasActiveRun: () => false,
    branchIdsFor: () => ['b1'],
    loadStaleRows: async () => [],
    snapshotInstalled: async () => [],
    resolveConfig: () => ({ ok: true, config: cfg }),
    revalidateRows: async (_config: EmbedderConfig, rows: EmbeddedFieldRow[]) => ({
      staleRows: rows,
      freshOps: [],
    }),
    embedRows,
    runInTransaction: runInTransaction as unknown as DrainDeps['runInTransaction'],
    onDrained,
    setTimer,
    clearTimer,
    ...over,
  }
  const ctrl = createDrainController(deps)
  return { ctrl, runInTransaction, embedRows, onDrained, setTimer, clearTimer }
}

// Drives the next pass off the armed retry rather than a fresh idle note: an
// idle note is deliberately ignored while this story already has one pending.
async function nextBackoffPass(setTimer: Mock, ms: number): Promise<void> {
  await vi.waitFor(() => expect(setTimer).toHaveBeenCalledWith(expect.any(Function), ms))
  await vi.advanceTimersByTimeAsync(ms)
}

describe('drain controller', () => {
  beforeEach(() => {
    vi.useFakeTimers()
  })
  afterEach(() => {
    vi.clearAllTimers()
    vi.useRealTimers()
    vi.restoreAllMocks()
  })

  it('drains stale rows after noteIdle when no run is active', async () => {
    const rows = [row('e1'), row('e2')]
    const { ctrl, embedRows, runInTransaction, onDrained } = makeController({
      loadStaleRows: async () => rows,
    })

    ctrl.noteIdle('s1')
    await vi.advanceTimersByTimeAsync(0)

    expect(embedRows).toHaveBeenCalledOnce()
    expect(embedRows).toHaveBeenCalledWith(cfg, rows)
    expect(runInTransaction).toHaveBeenCalledOnce()
    expect(onDrained).toHaveBeenCalledWith('s1')
  })

  // retrieval.md → Compute lifecycle: "revalidates to 0 with no re-embed".
  it('embeds only what revalidation still finds stale, committing the rest as clears', async () => {
    const clear: SqlOp = { sql: 'CLEAR e1', params: [] }
    const { ctrl, embedRows, runInTransaction, onDrained } = makeController({
      loadStaleRows: async () => [row('e1'), row('e2')],
      revalidateRows: async (_config, loaded) => ({
        staleRows: loaded.filter((r) => r.id === 'e2'),
        freshOps: [clear],
      }),
    })

    ctrl.noteIdle('s1')
    await vi.advanceTimersByTimeAsync(0)

    expect(embedRows).toHaveBeenCalledExactlyOnceWith(cfg, [row('e2')])
    // The clears commit ahead of the batch, in their own transaction.
    expect(runInTransaction).toHaveBeenCalledTimes(2)
    expect(runInTransaction.mock.calls[0][0]).toEqual([clear])
    expect(onDrained).toHaveBeenCalledWith('s1')
  })

  it('spends no embed call when every loaded row revalidates fresh', async () => {
    const clears: SqlOp[] = [
      { sql: 'CLEAR e1', params: [] },
      { sql: 'CLEAR e2', params: [] },
    ]
    const { ctrl, embedRows, runInTransaction, onDrained } = makeController({
      loadStaleRows: async () => [row('e1'), row('e2')],
      revalidateRows: async () => ({ staleRows: [], freshOps: clears }),
    })

    ctrl.noteIdle('s1')
    await vi.advanceTimersByTimeAsync(0)

    expect(embedRows).not.toHaveBeenCalled()
    expect(runInTransaction).toHaveBeenCalledExactlyOnceWith(clears)
    // No batch ran, so this pass is the only thing that will ever recount the
    // rows it just cleaned — the status sink has to hear about it anyway.
    expect(onDrained).toHaveBeenCalledExactlyOnceWith('s1')
  })

  // Revalidation is wide enough for a swap, a turn or a teardown to land inside
  // it — and phase 2 then deletes the vectors those clears vouch for.
  const clearsWithheldWhen = async (over: Partial<DrainDeps>) => {
    const { ctrl, runInTransaction, onDrained, embedRows } = makeController({
      loadStaleRows: async () => [row('e1')],
      revalidateRows: async () => ({
        staleRows: [],
        freshOps: [{ sql: 'CLEAR e1', params: [] }],
      }),
      ...over,
    })
    ctrl.noteIdle('s1')
    await vi.advanceTimersByTimeAsync(0)
    ctrl.stop()
    return { runInTransaction, onDrained, embedRows }
  }

  it('withholds the clears when a swap starts during revalidation', async () => {
    let calls = 0
    const { runInTransaction, onDrained } = await clearsWithheldWhen({
      resolveConfig: () => {
        calls += 1
        return calls === 1 ? { ok: true, config: cfg } : { ok: false, reason: 'no-model' }
      },
    })

    expect(runInTransaction).not.toHaveBeenCalled()
    expect(onDrained).not.toHaveBeenCalled()
  })

  // The interleave `.ok` alone cannot see: a swap that starts AND settles inside
  // one pass resolves ok again, under a different embedder.
  it('withholds the clears when a swap completes onto another model mid-pass', async () => {
    let calls = 0
    const swapped: EmbedderConfig = {
      backend: 'local',
      modelId: 'Xenova/bge-small-en',
      dim: 384,
      documentPrefix: '',
      queryPrefix: '',
    }
    const { runInTransaction, onDrained } = await clearsWithheldWhen({
      resolveConfig: () => {
        calls += 1
        return { ok: true, config: calls === 1 ? cfg : swapped }
      },
    })

    expect(runInTransaction).not.toHaveBeenCalled()
    expect(onDrained).not.toHaveBeenCalled()
  })

  // Same model at a different effective dim lands in another vec family, so a
  // clear from the old one describes nothing retrieval reads.
  it('withholds the clears when only the served dim changed mid-pass', async () => {
    let calls = 0
    const retruncated: EmbedderConfig = {
      backend: 'provider',
      providerId: 'prov1',
      modelId: 'text-embedding-3-small',
      dim: 1536,
      truncation: { effectiveDim: 512, serverSide: false },
    }
    const native: EmbedderConfig = {
      backend: 'provider',
      providerId: 'prov1',
      modelId: 'text-embedding-3-small',
      dim: 1536,
      truncation: null,
    }
    const { runInTransaction, onDrained } = await clearsWithheldWhen({
      resolveConfig: () => {
        calls += 1
        return { ok: true, config: calls === 1 ? retruncated : native }
      },
    })

    expect(runInTransaction).not.toHaveBeenCalled()
    expect(onDrained).not.toHaveBeenCalled()
  })

  it('withholds the clears when a run starts during revalidation', async () => {
    let calls = 0
    const { runInTransaction, onDrained } = await clearsWithheldWhen({
      hasActiveRun: () => {
        calls += 1
        return calls > 1
      },
    })

    expect(runInTransaction).not.toHaveBeenCalled()
    expect(onDrained).not.toHaveBeenCalled()
  })

  it('withholds the clears when the controller is torn down during revalidation', async () => {
    let release: () => void = () => {}
    const gate = new Promise<void>((resolve) => {
      release = resolve
    })
    const { ctrl, runInTransaction, onDrained } = makeController({
      loadStaleRows: async () => [row('e1')],
      revalidateRows: async () => {
        await gate
        return { staleRows: [], freshOps: [{ sql: 'CLEAR e1', params: [] }] }
      },
    })

    ctrl.noteIdle('s1')
    await vi.advanceTimersByTimeAsync(0)
    ctrl.stop()
    release()
    await vi.advanceTimersByTimeAsync(0)

    expect(runInTransaction).not.toHaveBeenCalled()
    expect(onDrained).not.toHaveBeenCalled()
  })

  it('leaves the status sink alone on a pass that cleans nothing', async () => {
    const embedRows = vi.fn(async () => {
      throw new Error('embedder down')
    })
    const { ctrl, runInTransaction, onDrained } = makeController({
      loadStaleRows: async () => [row('e1')],
      revalidateRows: async (_config, loaded) => ({ staleRows: loaded, freshOps: [] }),
      embedRows,
    })
    vi.spyOn(logger, 'warn').mockImplementation(() => {})

    ctrl.noteIdle('s1')
    await vi.advanceTimersByTimeAsync(0)

    expect(embedRows).toHaveBeenCalled()
    expect(runInTransaction).not.toHaveBeenCalled()
    expect(onDrained).not.toHaveBeenCalled()
    ctrl.stop()
  })

  it('skips while a run is active and retries after the next noteIdle', async () => {
    let active = true
    const { ctrl, embedRows } = makeController({
      hasActiveRun: () => active,
      loadStaleRows: async () => [row('e1')],
    })

    ctrl.noteIdle('s1')
    await vi.advanceTimersByTimeAsync(0)
    expect(embedRows).not.toHaveBeenCalled()

    active = false
    ctrl.noteIdle('s1')
    await vi.advanceTimersByTimeAsync(0)
    expect(embedRows).toHaveBeenCalledOnce()
  })

  it('backs off 5s -> 30s -> 120s while the embedder fails, resets on success', async () => {
    let fail = true
    const embedRows = vi.fn(async () => {
      if (fail) throw new Error('embedder down')
      return [] as SqlOp[]
    })
    const { ctrl, setTimer } = makeController({
      loadStaleRows: async () => [row('e1')],
      embedRows,
    })

    ctrl.noteIdle('s1')
    await vi.advanceTimersByTimeAsync(0)
    await vi.advanceTimersByTimeAsync(5_000)
    await vi.advanceTimersByTimeAsync(30_000)
    await vi.advanceTimersByTimeAsync(120_000)
    await vi.advanceTimersByTimeAsync(120_000)

    expect(setTimer.mock.calls.map((c) => c[1])).toEqual([
      0, 5_000, 30_000, 120_000, 120_000, 120_000,
    ])

    // A full-success drain resets the backoff ladder.
    fail = false
    await vi.advanceTimersByTimeAsync(120_000)
    fail = true
    ctrl.noteIdle('s1')
    await vi.advanceTimersByTimeAsync(0)

    expect(setTimer.mock.calls.slice(-2).map((c) => c[1])).toEqual([0, 5_000])
  })

  it('never throws to the caller when embed fails (logs and re-schedules)', async () => {
    const warnSpy = vi.spyOn(logger, 'warn').mockImplementation(() => {})
    const embedRows = vi.fn(async () => {
      throw new Error('boom')
    })
    const { ctrl, setTimer } = makeController({
      loadStaleRows: async () => [row('e1')],
      embedRows,
    })

    ctrl.noteIdle('s1')
    await expect(vi.advanceTimersByTimeAsync(0)).resolves.not.toThrow()

    expect(embedRows).toHaveBeenCalled()
    expect(warnSpy).toHaveBeenCalledWith(
      'embedder.drain_batches_failed',
      expect.objectContaining({
        storyId: 's1',
        failedRows: 1,
        error: expect.stringContaining('boom'),
      }),
    )
    // Re-scheduled at the first backoff step after the failure.
    expect(setTimer.mock.calls.at(-1)?.[1]).toBe(5_000)
  })

  it('a failing batch does not block the batches behind it', async () => {
    const warnSpy = vi.spyOn(logger, 'warn').mockImplementation(() => {})
    // 40 rows -> 3 batches of 16/16/8, and the FIRST one fails — the shape that
    // matters, because every attempt restarts at row 0, so aborting the pass on a
    // batch failure would starve the rows behind it indefinitely.
    const rows = Array.from({ length: 40 }, (_, i) => row(`e${i + 1}`))
    let call = 0
    const embedRows = vi.fn(async () => {
      call += 1
      if (call === 1) throw new Error('poison row')
      return [] as SqlOp[]
    })
    const { ctrl, onDrained, setTimer } = makeController({
      loadStaleRows: async () => rows,
      embedRows,
    })

    ctrl.noteIdle('s1')
    await vi.advanceTimersByTimeAsync(0)

    expect(embedRows).toHaveBeenCalledTimes(3)
    // Batches 2 and 3 landed despite batch 1 failing.
    expect(onDrained).toHaveBeenCalledTimes(2)
    expect(warnSpy).toHaveBeenCalledWith(
      'embedder.drain_batches_failed',
      expect.objectContaining({ failedRows: 16, totalRows: 40 }),
    )
    // Still retried, so the failed rows get another pass.
    expect(setTimer.mock.calls.at(-1)?.[1]).toBe(5_000)
  })

  it('an idle note does not replace an armed backoff retry', async () => {
    vi.spyOn(logger, 'warn').mockImplementation(() => {})
    const embedRows = vi.fn(async () => {
      throw new Error('provider down')
    })
    const { ctrl, setTimer } = makeController({
      loadStaleRows: async () => [row('e1')],
      embedRows,
    })

    ctrl.noteIdle('s1')
    await vi.advanceTimersByTimeAsync(0)
    const afterFirstPass = embedRows.mock.calls.length
    expect(setTimer.mock.calls.at(-1)?.[1]).toBe(5_000)

    // Idle notes under a down embedder must not pull the retry forward: the
    // ladder owns the cadence, or a story that emits them often never backs off.
    ctrl.noteIdle('s1')
    ctrl.noteIdle('s1')
    await vi.advanceTimersByTimeAsync(4_999)
    expect(embedRows.mock.calls.length).toBe(afterFirstPass)

    await vi.advanceTimersByTimeAsync(1)
    expect(embedRows.mock.calls.length).toBeGreaterThan(afterFirstPass)
    ctrl.stop()
  })

  it('a retry armed for another story does not block this one', async () => {
    vi.spyOn(logger, 'warn').mockImplementation(() => {})
    const embedRows = vi.fn(async () => {
      throw new Error('provider down')
    })
    const { ctrl } = makeController({ loadStaleRows: async () => [row('e1')], embedRows })

    ctrl.noteIdle('sA')
    await vi.advanceTimersByTimeAsync(0)
    expect(embedRows).toHaveBeenCalledTimes(1)

    // sA's pending retry drains a story nobody has open; deferring to it would
    // strand the story the user actually switched to.
    ctrl.noteIdle('sB')
    await vi.advanceTimersByTimeAsync(0)
    expect(embedRows).toHaveBeenCalledTimes(2)
    ctrl.stop()
  })

  it('kick() drains immediately and resets backoff', async () => {
    let fail = true
    const embedRows = vi.fn(async () => {
      if (fail) throw new Error('down')
      return [] as SqlOp[]
    })
    const { ctrl, setTimer } = makeController({
      loadStaleRows: async () => [row('e1')],
      embedRows,
    })

    ctrl.noteIdle('s1')
    await vi.advanceTimersByTimeAsync(0)
    await vi.advanceTimersByTimeAsync(5_000)
    const callsBeforeKick = embedRows.mock.calls.length

    fail = false
    ctrl.kick('s1')
    await vi.advanceTimersByTimeAsync(0)
    expect(embedRows.mock.calls.length).toBe(callsBeforeKick + 1)

    // Backoff was reset by the kick: the next failure re-starts the ladder at 5s.
    fail = true
    ctrl.noteIdle('s1')
    await vi.advanceTimersByTimeAsync(0)
    expect(setTimer.mock.calls.at(-1)?.[1]).toBe(5_000)
  })

  it('replays a kick received while another story drain is running', async () => {
    let releaseStoryA: () => void = () => {}
    const storyAGate = new Promise<void>((resolve) => {
      releaseStoryA = resolve
    })
    const scheduled: (() => void)[] = []
    const setTimer = vi.fn((fn: () => void) => {
      scheduled.push(fn)
      return fn
    })
    const embedRows = vi.fn(async (_config: EmbedderConfig, rows: EmbeddedFieldRow[]) => {
      if (rows[0]?.id === 'story-a') await storyAGate
      return [] as SqlOp[]
    })
    const { ctrl } = makeController({
      branchIdsFor: (storyId) => [storyId],
      loadStaleRows: async ([storyId]) => [row(storyId)],
      embedRows,
      setTimer,
    })

    ctrl.kick('story-a')
    scheduled.shift()?.()
    await vi.waitFor(() => expect(embedRows).toHaveBeenCalledWith(cfg, [row('story-a')]))

    ctrl.kick('story-b')
    expect(scheduled).toHaveLength(0)

    releaseStoryA()
    await vi.waitFor(() => expect(scheduled).toHaveLength(1))
    scheduled.shift()?.()
    await vi.waitFor(() => expect(embedRows).toHaveBeenCalledWith(cfg, [row('story-b')]))
  })

  it('aborts between batches when a run starts mid-drain', async () => {
    const rows = Array.from({ length: 20 }, (_, i) => row(`e${i}`))
    let checks = 0
    const hasActiveRun = () => {
      checks += 1
      // 1: top-of-drain guard, 2: first-batch guard -> both false;
      // 3: second-batch guard -> true, yields before the second batch.
      return checks >= 3
    }
    const { ctrl, embedRows, runInTransaction, onDrained } = makeController({
      loadStaleRows: async () => rows,
      hasActiveRun,
    })

    ctrl.noteIdle('s1')
    await vi.advanceTimersByTimeAsync(0)

    expect(embedRows).toHaveBeenCalledOnce()
    expect(runInTransaction).toHaveBeenCalledOnce()
    expect(onDrained).toHaveBeenCalledExactlyOnceWith('s1')
  })

  it('drained vectors match a direct embed of the same rows', async () => {
    const { embedAndBuildVecOps, embedTexts } = await import('./service')

    const deterministicVec = (text: string): Float32Array => {
      const v = new Float32Array(384)
      for (let i = 0; i < text.length; i += 1) v[text.charCodeAt(i) % 384] += 1
      v[0] += 1 // guarantee a non-zero vector for l2Normalize
      return v
    }
    mocks.embedLocal.mockImplementation(async (_id: string, texts: string[]) => ({
      vectors: texts.map(deterministicVec),
      dim: 384,
      truncated: [],
    }))

    const { sqlite, runInTransaction } = await createTestDb()
    seedStaleEntities(sqlite, [row('e1'), row('e2')])

    const exec = async (sql: string) => {
      sqlite.exec(sql)
    }
    const { ctrl } = makeController({
      loadStaleRows: async () => loadStaleEntities(sqlite),
      embedRows: (config, rows) => embedAndBuildVecOps(config, rows, exec),
      runInTransaction,
    })

    ctrl.noteIdle('s1')
    await vi.advanceTimersByTimeAsync(0)

    for (const staleRow of [row('e1'), row('e2')]) {
      const stored = sqlite
        .prepare('SELECT embedding FROM entities_vec_384 WHERE id = ? AND model_id = ?')
        .get(staleRow.id, MINILM) as { embedding: Uint8Array }
      const direct = await embedTexts(cfg, [compositeText(staleRow.fields)], 'document')
      const expected = new Uint8Array(direct.vectors[0].buffer)
      expect(Buffer.from(stored.embedding)).toEqual(Buffer.from(expected))
    }
  })

  it('stop() mid-flight prevents a re-armed retry timer when the embed then fails', async () => {
    let releaseEmbed: () => void = () => {}
    const embedGate = new Promise<void>((resolve) => {
      releaseEmbed = resolve
    })
    const embedRows = vi.fn(async () => {
      await embedGate
      throw new Error('embedder down')
    })
    const { ctrl, setTimer } = makeController({
      loadStaleRows: async () => [row('e1')],
      embedRows,
    })

    ctrl.noteIdle('s1')
    await vi.advanceTimersByTimeAsync(0) // drain starts, parks in the awaited embedRows
    expect(embedRows).toHaveBeenCalledOnce()

    ctrl.stop()
    const timerCallsAtStop = setTimer.mock.calls.length
    releaseEmbed() // embed rejects now, after stop()
    await vi.advanceTimersByTimeAsync(120_000)

    // The catch saw stopped === true, so no backoff retry was scheduled.
    expect(setTimer.mock.calls.length).toBe(timerCallsAtStop)
  })

  // model-management.md → Config resolution: one listing per pass, never one per batch.
  it('lists the installed models once for a pass over three batches', async () => {
    const rows = Array.from({ length: 40 }, (_, i) => row(`e${i + 1}`))
    const listing: readonly InstalledModelInfo[] = [installedModel(MINILM)]
    const snapshotInstalled = vi.fn(async () => listing)
    const resolveConfig = vi.fn<DrainDeps['resolveConfig']>(() => ({ ok: true, config: cfg }))
    const { ctrl, embedRows } = makeController({
      loadStaleRows: async () => rows,
      revalidateRows: async (_config, loaded) => ({
        staleRows: loaded,
        freshOps: [{ sql: 'CLEAR e0', params: [] }],
      }),
      snapshotInstalled,
      resolveConfig,
    })

    ctrl.noteIdle('s1')
    await vi.advanceTimersByTimeAsync(0)

    expect(embedRows).toHaveBeenCalledTimes(3)
    expect(snapshotInstalled).toHaveBeenCalledExactlyOnceWith('s1')
    // The pass's own resolve, the check before the revalidation clears commit, then the check
    // at each batch's top: all against the one listing.
    expect(resolveConfig).toHaveBeenCalledTimes(5)
    for (const [storyId, installed] of resolveConfig.mock.calls) {
      expect(storyId).toBe('s1')
      expect(installed).toBe(listing)
    }
  })

  it('stops before the next batch once the story moves to another model', async () => {
    const rows = Array.from({ length: 40 }, (_, i) => row(`e${i + 1}`))
    let modelId = MINILM
    const config = (): EmbedderConfig => ({
      backend: 'local',
      modelId,
      dim: 384,
      documentPrefix: '',
      queryPrefix: '',
    })
    const embedRows = vi.fn(async (_config: EmbedderConfig, _batch: EmbeddedFieldRow[]) => {
      // The user switches the story's model while the first batch embeds.
      modelId = 'Xenova/bge-small-en'
      return [] as SqlOp[]
    })
    const { ctrl, runInTransaction } = makeController({
      loadStaleRows: async () => rows,
      resolveConfig: () => ({ ok: true, config: config() }),
      embedRows,
    })

    ctrl.noteIdle('s1')
    await vi.advanceTimersByTimeAsync(0)

    expect(embedRows).toHaveBeenCalledTimes(1)
    expect(runInTransaction).toHaveBeenCalledTimes(1)
  })

  it('backs off a pass whose listing fails, embedding nothing', async () => {
    const warn = vi.spyOn(logger, 'warn').mockImplementation(() => {})
    const { ctrl, embedRows, setTimer } = makeController({
      loadStaleRows: async () => [row('e1')],
      snapshotInstalled: async () => {
        throw new Error('listing failed')
      },
    })

    ctrl.noteIdle('s1')
    await vi.advanceTimersByTimeAsync(0)

    expect(embedRows).not.toHaveBeenCalled()
    expect(warn).toHaveBeenCalledWith(
      'embedder.drain_failed',
      expect.objectContaining({ storyId: 's1', error: 'listing failed' }),
    )
    expect(setTimer.mock.calls.at(-1)?.[1]).toBe(5_000)
    ctrl.stop()
  })

  // A remove must see the pass from its first await, before any listing lands.
  it('reports the running story from the first await of a pass until it settles', async () => {
    let release: () => void = () => {}
    const gate = new Promise<void>((resolve) => {
      release = resolve
    })
    const { ctrl } = makeController({
      snapshotInstalled: async () => {
        await gate
        return []
      },
      loadStaleRows: async () => [row('e1')],
    })
    expect(ctrl.runningStoryId()).toBeNull()

    ctrl.noteIdle('s1')
    await vi.advanceTimersByTimeAsync(0)
    expect(ctrl.runningStoryId()).toBe('s1')

    release()
    await vi.advanceTimersByTimeAsync(0)
    expect(ctrl.runningStoryId()).toBeNull()
  })

  it('clears the running story after a pass that throws', async () => {
    vi.spyOn(logger, 'warn').mockImplementation(() => {})
    let fail: () => void = () => {}
    const gate = new Promise<void>((_resolve, reject) => {
      fail = () => reject(new Error('db gone'))
    })
    const { ctrl } = makeController({ loadStaleRows: () => gate.then(() => []) })

    ctrl.noteIdle('s1')
    await vi.advanceTimersByTimeAsync(0)
    expect(ctrl.runningStoryId()).toBe('s1')

    fail()
    await vi.advanceTimersByTimeAsync(0)
    expect(ctrl.runningStoryId()).toBeNull()
    ctrl.stop()
  })

  it('retires a controller stopped while idle', () => {
    const { ctrl } = makeController()
    expect(ctrl.isRetired()).toBe(false)

    ctrl.stop()

    expect(ctrl.isRetired()).toBe(true)
  })

  // A boot re-run stops the controller while a pass may still be embedding.
  it('retires a controller stopped mid-pass only once that pass settles', async () => {
    const embedded = Promise.withResolvers<SqlOp[]>()
    const embedRows = vi.fn(() => embedded.promise)
    const { ctrl } = makeController({ loadStaleRows: async () => [row('e1')], embedRows })

    ctrl.noteIdle('s1')
    await vi.advanceTimersByTimeAsync(0)
    expect(embedRows).toHaveBeenCalledOnce()
    ctrl.stop()
    expect(ctrl.isRetired()).toBe(false)

    embedded.resolve([])
    await vi.advanceTimersByTimeAsync(0)
    expect(ctrl.isRetired()).toBe(true)
  })
})

function seedStaleEntities(sqlite: DatabaseSync, rows: EmbeddedFieldRow[]): void {
  const now = 1000
  sqlite
    .prepare(
      'INSERT INTO stories (id, title, settings, created_at, updated_at) VALUES (?, ?, ?, ?, ?)',
    )
    .run('s1', 'S', JSON.stringify({ embedding_model_id: MINILM }), now, now)
  sqlite
    .prepare('INSERT INTO branches (id, story_id, name, created_at) VALUES (?, ?, ?, ?)')
    .run('b1', 's1', 'main', now)
  const ins = sqlite.prepare(
    `INSERT INTO entities (id, branch_id, kind, name, description, status, injection_mode, embedding_stale, created_at, updated_at)
     VALUES (?, ?, 'character', ?, ?, 'active', 'auto', 1, ?, ?)`,
  )
  for (const r of rows) ins.run(r.id, r.branchId, r.fields[0], r.fields[1], now, now)
}

function loadStaleEntities(sqlite: DatabaseSync): EmbeddedFieldRow[] {
  const rows = sqlite
    .prepare('SELECT id, branch_id, name, description FROM entities WHERE embedding_stale = 1')
    .all() as { id: string; branch_id: string; name: string; description: string }[]
  return rows.map((r) => ({
    kind: 'entity',
    id: r.id,
    branchId: r.branch_id,
    fields: [r.name, r.description],
  }))
}

describe('poison-row isolation', () => {
  const warn = () => vi.spyOn(logger, 'warn').mockImplementation(() => {})

  // 20 rows -> batches of 16 + 4; `e7` can never be embedded.
  function poisonSetup() {
    const rows = Array.from({ length: 20 }, (_, i) => row(`e${i + 1}`))
    const embedRows = vi.fn(async (_c: EmbedderConfig, batch: EmbeddedFieldRow[]) => {
      if (batch.some((r) => r.id === 'e7')) throw new Error('input too long')
      return [] as SqlOp[]
    })
    return { rows, embedRows }
  }

  beforeEach(() => {
    vi.useFakeTimers()
  })
  afterEach(() => {
    vi.clearAllTimers()
    vi.useRealTimers()
    vi.restoreAllMocks()
  })

  it('leaves the first failing pass alone, then isolates on the second', async () => {
    warn()
    const { rows, embedRows } = poisonSetup()
    const { ctrl, setTimer } = makeController({ loadStaleRows: async () => rows, embedRows })

    ctrl.noteIdle('s1')
    await vi.waitFor(() => expect(embedRows).toHaveBeenCalled())
    // Pass 1: two batch calls, the poisoned one failing whole. No single-row calls,
    // because one transient provider outage must not cost BATCH_SIZE calls a cycle.
    const firstPass = embedRows.mock.calls.length
    expect(embedRows.mock.calls.every(([, batch]) => batch.length > 1)).toBe(true)

    await nextBackoffPass(setTimer, 5_000)
    await vi.waitFor(() => expect(embedRows.mock.calls.length).toBeGreaterThan(firstPass + 2))
    // Pass 2 re-runs the failing batch row by row to find what is actually at fault.
    const singles = embedRows.mock.calls.filter(([, batch]) => batch.length === 1)
    expect(singles).toHaveLength(16)
    ctrl.stop()
  })

  it('quarantines only the row that fails alone, and drains its batch-mates', async () => {
    warn()
    const { rows, embedRows } = poisonSetup()
    const { ctrl, setTimer } = makeController({ loadStaleRows: async () => rows, embedRows })

    ctrl.noteIdle('s1')
    await vi.waitFor(() => expect(embedRows).toHaveBeenCalled())
    await nextBackoffPass(setTimer, 5_000)
    await vi.waitFor(() =>
      expect(embedRows.mock.calls.some(([, b]) => b.length === 1 && b[0].id === 'e7')).toBe(true),
    )

    embedRows.mockClear()
    await nextBackoffPass(setTimer, 30_000)
    await vi.waitFor(() => expect(embedRows).toHaveBeenCalled())
    // e7 is out of the working set; the 15 rows it was batched with are not.
    const seen = embedRows.mock.calls.flatMap(([, batch]) => batch.map((r) => r.id))
    expect(seen).not.toContain('e7')
    expect(seen).toContain('e1')
    ctrl.stop()
  })

  it('an explicit kick clears the quarantine', async () => {
    warn()
    const { rows, embedRows } = poisonSetup()
    const { ctrl, setTimer } = makeController({ loadStaleRows: async () => rows, embedRows })

    ctrl.noteIdle('s1')
    await vi.waitFor(() => expect(embedRows).toHaveBeenCalled())
    await nextBackoffPass(setTimer, 5_000)
    await vi.waitFor(() =>
      expect(embedRows.mock.calls.some(([, b]) => b.length === 1 && b[0].id === 'e7')).toBe(true),
    )

    embedRows.mockClear()
    // The kick means the reason a row failed may be gone (embedder recovered, model
    // downloaded), so nothing may stay excluded on the strength of an old failure.
    ctrl.kick('s1')
    await vi.waitFor(() => expect(embedRows).toHaveBeenCalled())
    expect(embedRows.mock.calls.flatMap(([, b]) => b.map((r) => r.id))).toContain('e7')
    ctrl.stop()
  })

  it('quarantines nothing when every row in the batch fails alone', async () => {
    warn()
    const rows = Array.from({ length: 4 }, (_, i) => row(`e${i + 1}`))
    // A provider outage, not a content problem: isolating finds no innocent rows.
    const embedRows = vi.fn(
      async (_c: EmbedderConfig, _batch: EmbeddedFieldRow[]): Promise<SqlOp[]> => {
        throw new Error('connection refused')
      },
    )
    const { ctrl, setTimer } = makeController({ loadStaleRows: async () => rows, embedRows })

    ctrl.noteIdle('s1')
    await vi.waitFor(() => expect(embedRows).toHaveBeenCalled())
    await nextBackoffPass(setTimer, 5_000)
    await vi.waitFor(() => expect(embedRows.mock.calls.some(([, b]) => b.length === 1)).toBe(true))

    embedRows.mockClear()
    await nextBackoffPass(setTimer, 30_000)
    await vi.waitFor(() => expect(embedRows).toHaveBeenCalled())
    // Every row is still in play — quarantining the batch would strand rows that
    // are perfectly embeddable once the embedder is back.
    const seen = embedRows.mock.calls.flatMap(([, b]) => b.map((r) => r.id))
    expect(new Set(seen)).toEqual(new Set(['e1', 'e2', 'e3', 'e4']))
    ctrl.stop()
  })
})
