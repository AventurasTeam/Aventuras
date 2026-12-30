import type { DatabaseSync } from 'node:sqlite'

import { afterEach, describe, expect, it, vi } from 'vitest'

import type { ProbeCapturePayload } from '@/lib/db'
import { logger } from '@/lib/diagnostics'
import { retrievalPartial } from '@/lib/retrieval/__tests__/outcome'

import {
  captureInput,
  failureCapture,
  loreBundle,
  seededDb,
  successCapture,
  successOutcome,
} from './__tests__/fixtures'
import {
  __resetCaptureChanges,
  __setFailedCaptureWrites,
  failedCaptureWrites,
  onCapturesChanged,
} from './changes'
import { decompressPayload } from './compress'
import { buildCapturePayload } from './payload'
import { buildCaptureSummary, captureSummarySchema } from './summary'
import {
  CAPTURE_CAP,
  writeProbeCapture,
  type CaptureWriteDeps,
  type CaptureWriteInput,
} from './writer'

describe('writeProbeCapture', () => {
  // The counts are module state: a failing case would leave its own to the next.
  afterEach(() => {
    vi.restoreAllMocks()
    __resetCaptureChanges()
  })

  it('writes one row when both gates are on', async () => {
    const { sqlite, runInTransaction } = await seededDb()

    const result = await writeProbeCapture({ runInTransaction }, captureInput())

    expect(result).toBe('written')
    expect(sqlite.prepare('SELECT count(*) AS n FROM probe_captures').get()).toMatchObject({
      n: 1,
    })
  })

  it.each([
    ['app gate off', { appGateOn: false, storyGateOn: true }],
    ['story gate off', { appGateOn: true, storyGateOn: false }],
  ])('writes nothing when the %s', async (_label, gates) => {
    const { sqlite, runInTransaction } = await seededDb()

    const result = await writeProbeCapture({ runInTransaction }, captureInput(gates))

    expect(result).toBe('gated')
    expect(sqlite.prepare('SELECT count(*) AS n FROM probe_captures').get()).toMatchObject({
      n: 0,
    })
  })

  it('writes the row read back from the db, matching the input identity', async () => {
    const { sqlite, runInTransaction } = await seededDb()
    const testInput = captureInput()

    await writeProbeCapture({ runInTransaction }, testInput)

    const row = sqlite.prepare('SELECT * FROM probe_captures WHERE id = ?').get('pc_1') as Record<
      string,
      unknown
    >
    expect(row).toMatchObject({
      branch_id: 'br_a',
      id: 'pc_1',
      target_entry_id: 'ent_1',
      action_id: 'act_1',
      captured_at: 1000,
      capture_mode: 'light',
      embedding_model_id: 'Xenova/all-MiniLM-L6-v2',
      failure_reason: null,
    })
    // fflate stamps the current second into the gzip header, so two independently
    // compressed copies of identical JSON differ whenever a second boundary falls
    // between them. Decoding proves the stored blob round-trips without depending
    // on gzip being deterministic in time.
    expect(decompressPayload(row.payload as Uint8Array)).toEqual(buildCapturePayload(testInput))
  })

  it("stores the input's action id on the row", async () => {
    const { sqlite, runInTransaction } = await seededDb()

    await writeProbeCapture({ runInTransaction }, captureInput({ actionId: 'act_row_7' }))

    expect(
      sqlite.prepare('SELECT action_id FROM probe_captures WHERE id = ?').get('pc_1'),
    ).toMatchObject({ action_id: 'act_row_7' })
  })

  it.each<[string, Partial<CaptureWriteInput>]>([
    ['a light capture', { outcome: successCapture(undefined, 'light') }],
    ['a deep capture', { outcome: successCapture(undefined, 'deep') }],
    [
      'a failed capture',
      {
        outcome: failureCapture(
          { reason: 'call', detail: 'provider unreachable' },
          retrievalPartial({ stage: 'query_embed' }),
        ),
      },
    ],
  ])(
    'stores a summary of %s that parses and agrees with the payload beside it',
    async (_label, overrides) => {
      const { sqlite, runInTransaction } = await seededDb()
      const input = captureInput({
        entryNumber: 4,
        chapterNumber: 2,
        userAction: 'Mira reads the tide marks.',
        ...overrides,
      })

      expect(await writeProbeCapture({ runInTransaction }, input)).toBe('written')

      const row = sqlite
        .prepare('SELECT summary, payload FROM probe_captures WHERE id = ?')
        .get('pc_1') as { summary: string; payload: Uint8Array }
      const stored = decompressPayload(row.payload) as ProbeCapturePayload
      expect(captureSummarySchema.parse(JSON.parse(row.summary))).toEqual(
        buildCaptureSummary(stored),
      )
    },
  )

  // The first query, which holds the whole action, is absent from a capture failed this early.
  it("names a capture failed at resolve by its action's words", async () => {
    const { sqlite, runInTransaction } = await seededDb()

    await writeProbeCapture(
      { runInTransaction },
      captureInput({
        entryNumber: 7,
        chapterNumber: 2,
        userAction: 'I draw the blade and step into the flooded hall.',
        outcome: failureCapture(
          { reason: 'init', detail: 'no embedding model is set for this story' },
          { stage: 'resolve' },
        ),
      }),
    )

    const { summary } = sqlite
      .prepare('SELECT summary FROM probe_captures WHERE id = ?')
      .get('pc_1') as { summary: string }
    expect(captureSummarySchema.parse(JSON.parse(summary))).toMatchObject({
      entry_number: 7,
      chapter_number: 2,
      action_excerpt: 'I draw the blade and step into the flooded hall.',
      seated: { entities: 0, lore: 0, happenings: 0, threads: 0, chapters: 0 },
      failure_stage: 'resolve',
      failure_detail: 'no embedding model is set for this story',
    })
  })

  it('derives failure_reason from a failed outcome instead of a caller-supplied field', async () => {
    const { sqlite, runInTransaction } = await seededDb()

    await writeProbeCapture(
      { runInTransaction },
      captureInput({
        outcome: failureCapture(
          { reason: 'call', detail: 'provider unreachable' },
          retrievalPartial({ stage: 'query_embed' }),
        ),
      }),
    )

    const row = sqlite.prepare('SELECT failure_reason FROM probe_captures WHERE id = ?').get('pc_1')
    expect(row).toMatchObject({ failure_reason: 'call' })
  })

  it('writes a null model id for a resolve failure whose story names no model', async () => {
    const { sqlite, runInTransaction } = await seededDb()

    await writeProbeCapture(
      { runInTransaction },
      captureInput({
        outcome: failureCapture(
          { reason: 'init', detail: 'embedder not configured: no-model' },
          { stage: 'resolve' },
          null,
        ),
      }),
    )

    const row = sqlite
      .prepare('SELECT embedding_model_id, failure_reason FROM probe_captures WHERE id = ?')
      .get('pc_1')
    expect(row).toMatchObject({ embedding_model_id: null, failure_reason: 'init' })
  })

  it('evicts the oldest across branches at the 101st capture for the story, without touching another story', async () => {
    const { sqlite, runInTransaction } = await seededDb()

    // st_2's captures predate every st_1 capture below — the rows a story-
    // unscoped evict would reach for first, since it would sort globally
    // rather than within st_1 alone.
    for (let i = 0; i < 3; i++) {
      await writeProbeCapture(
        { runInTransaction },
        captureInput({ id: `pc_other_${i}`, branchId: 'br_c', capturedAt: i }),
      )
    }

    for (let i = 0; i < 100; i++) {
      await writeProbeCapture(
        { runInTransaction },
        captureInput({
          id: `pc_${i}`,
          branchId: i % 2 === 0 ? 'br_a' : 'br_b',
          capturedAt: 1000 + i,
        }),
      )
    }
    await writeProbeCapture(
      { runInTransaction },
      captureInput({ id: 'pc_100', branchId: 'br_b', capturedAt: 2000 }),
    )

    const rows = sqlite
      .prepare('SELECT id, branch_id FROM probe_captures ORDER BY captured_at')
      .all() as { id: string; branch_id: string }[]
    const st1Rows = rows.filter((r) => r.branch_id !== 'br_c')
    const st2Rows = rows.filter((r) => r.branch_id === 'br_c')

    expect(st1Rows).toHaveLength(100)
    // pc_0 was written on br_a; a br_b write evicting it is what makes the trim
    // per story rather than per branch.
    expect(st1Rows.map((r) => r.id)).not.toContain('pc_0')
    expect(st1Rows.map((r) => r.id)).toContain('pc_100')
    expect(st2Rows.map((r) => r.id)).toEqual(['pc_other_0', 'pc_other_1', 'pc_other_2'])
  })

  // By its time the capture written under it would be the oldest, and evict itself.
  it.each([
    ['', () => {}],
    // It may renumber the rows, and a backup's copy is made by one.
    [', after a VACUUM too', (sqlite: DatabaseSync) => sqlite.exec('VACUUM')],
  ])(
    'keeps a capture written under a clock set back, and evicts the first written%s',
    async (_label, between) => {
      const { sqlite, runInTransaction } = await seededDb()
      for (let i = 0; i < CAPTURE_CAP; i++) {
        await writeProbeCapture(
          { runInTransaction },
          captureInput({ id: `pc_${i}`, capturedAt: 10_000 + i }),
        )
      }
      // A gap in the row numbers, as a user's delete leaves.
      sqlite.exec("DELETE FROM probe_captures WHERE id = 'pc_50'")
      between(sqlite)

      for (const id of ['pc_back_1', 'pc_back_2']) {
        await writeProbeCapture({ runInTransaction }, captureInput({ id, capturedAt: 1_000 }))
      }

      const ids = sqlite.prepare('SELECT id FROM probe_captures ORDER BY captured_at').all() as {
        id: string
      }[]
      expect(ids).toHaveLength(CAPTURE_CAP)
      expect(
        ids
          .slice(0, 3)
          .map(({ id }) => id)
          .sort(),
      ).toEqual(['pc_1', 'pc_back_1', 'pc_back_2'])
    },
  )

  it('does not fail the turn when the write fails, and logs why', async () => {
    const runInTransaction = vi.fn().mockRejectedValue(new Error('UNIQUE constraint failed'))
    const warn = vi.spyOn(logger, 'warn').mockImplementation(() => {})

    const result = await writeProbeCapture(
      { runInTransaction },
      captureInput({ id: 'pc_9', actionId: 'act_9' }),
    )

    expect(result).toBe('failed')
    // Without the error's text a swallowed write can't be diagnosed. No cause: this error has none.
    expect(warn).toHaveBeenCalledWith(
      'memory.probe_capture_write_failed',
      { branchId: 'br_a', id: 'pc_9', error: 'UNIQUE constraint failed' },
      { actionId: 'act_9' },
    )
  })

  it('does not fail the turn when the write rejects with a value String cannot read', async () => {
    const runInTransaction = vi.fn().mockRejectedValue(Object.create(null))
    const warn = vi.spyOn(logger, 'warn').mockImplementation(() => {})

    await expect(writeProbeCapture({ runInTransaction }, captureInput())).resolves.toBe('failed')
    expect(warn).toHaveBeenCalledWith(
      'memory.probe_capture_write_failed',
      expect.objectContaining({ error: '[uncoercible value]' }),
      { actionId: 'act_1' },
    )
  })

  it("does not fail the turn when the error's cause cannot be read", async () => {
    const unreadable = new Error('disk I/O error')
    Object.defineProperty(unreadable, 'cause', {
      get: () => {
        throw new Error('no cause')
      },
    })
    const runInTransaction = vi.fn().mockRejectedValue(unreadable)
    const warn = vi.spyOn(logger, 'warn').mockImplementation(() => {})

    await expect(writeProbeCapture({ runInTransaction }, captureInput())).resolves.toBe('failed')
    expect(warn.mock.calls).toStrictEqual([
      [
        'memory.probe_capture_write_failed',
        { branchId: 'br_a', id: 'pc_1', error: 'disk I/O error' },
        { actionId: 'act_1' },
      ],
    ])
  })

  it('does not fail the turn when the payload cannot be encoded', async () => {
    // Seeded on purpose: against an unseeded db the branch_id FK rejects the
    // INSERT too, so 'failed' would hold even if the encode never threw.
    const { sqlite, runInTransaction } = await seededDb()
    const warn = vi.spyOn(logger, 'warn').mockImplementation(() => {})
    // Reaches payload.params.ranker, where JSON.stringify throws inside
    // compressPayload (probe.md → Capture write failure names gzip/encode
    // errors explicitly, not just DB errors).
    const circular: Record<string, unknown> = {}
    circular.self = circular

    const result = await writeProbeCapture(
      { runInTransaction },
      captureInput({ params: circular as unknown as CaptureWriteInput['params'] }),
    )

    expect(result).toBe('failed')
    // The encode is what failed, so the write never reached the db.
    expect(sqlite.prepare('SELECT count(*) AS n FROM probe_captures').get()).toMatchObject({
      n: 0,
    })
    // The error's own text is the same for a payload too large to compress; the cause tells.
    expect(warn).toHaveBeenCalledWith(
      'memory.probe_capture_write_failed',
      expect.objectContaining({
        error: 'probe capture payload could not be encoded',
        cause: expect.stringContaining('circular structure'),
      }),
      { actionId: 'act_1' },
    )
  })

  // A capture fault must not replace the error a failure path is about to rethrow.
  it('does not fail the turn when the summary cannot be built', async () => {
    const { sqlite, runInTransaction } = await seededDb()
    const warn = vi.spyOn(logger, 'warn').mockImplementation(() => {})
    const bundle = loreBundle()
    const success = successOutcome()
    // The payload copies a BigInt token count, and the summary's total then throws on it.
    const funnel = { ...bundle.funnel, tokensUsed: 1n as unknown as number }
    const unsummable = successCapture({
      ...success,
      bundles: { ...success.bundles, lore: { ...bundle, funnel } },
    })

    const result = await writeProbeCapture(
      { runInTransaction },
      captureInput({ outcome: unsummable }),
    )

    expect(result).toBe('failed')
    expect(sqlite.prepare('SELECT count(*) AS n FROM probe_captures').get()).toMatchObject({
      n: 0,
    })
    expect(warn).toHaveBeenCalledWith(
      'memory.probe_capture_write_failed',
      expect.objectContaining({ error: expect.stringMatching(/BigInt/) }),
      { actionId: 'act_1' },
    )
  })

  it("keeps the story's id out of the stored payload", async () => {
    const { sqlite, runInTransaction } = await seededDb()

    await writeProbeCapture({ runInTransaction }, captureInput({ storyId: 'st_1' }))

    const { payload } = sqlite
      .prepare('SELECT payload FROM probe_captures WHERE id = ?')
      .get('pc_1') as { payload: Uint8Array }
    const stored = decompressPayload(payload)
    expect(stored).not.toHaveProperty('storyId')
    expect(JSON.stringify(stored)).not.toContain('st_1')
  })

  describe('and the change signal', () => {
    const failing = (): CaptureWriteDeps => ({
      runInTransaction: vi.fn().mockRejectedValue(new Error('disk full')),
    })

    // The test db commits synchronously, so only a held batch shows a signal raised before it.
    it('raises it once after a saved write, its row there to read', async () => {
      const { sqlite, runInTransaction } = await seededDb()
      let commit = (): void => {}
      const committed = new Promise<void>((resolve) => {
        commit = resolve
      })
      const held: CaptureWriteDeps = {
        runInTransaction: async (ops) => {
          await committed
          await runInTransaction(ops)
        },
      }
      const found: string[][] = []
      onCapturesChanged(() => {
        const rows = sqlite.prepare('SELECT id FROM probe_captures').all() as { id: string }[]
        found.push(rows.map(({ id }) => id))
      })

      const write = writeProbeCapture(held, captureInput())
      expect(found).toEqual([])
      commit()

      expect(await write).toBe('written')
      expect(found).toEqual([['pc_1']])
    })

    it("raises it once a write, after the story's count of failures in a row has moved", async () => {
      const { runInTransaction } = await seededDb()
      vi.spyOn(logger, 'warn').mockImplementation(() => {})
      await writeProbeCapture(failing(), captureInput({ storyId: 'st_2', branchId: 'br_c' }))
      const heard: number[] = []
      onCapturesChanged(() => {
        heard.push(failedCaptureWrites('st_1'))
      })

      await writeProbeCapture(failing(), captureInput())
      await writeProbeCapture(failing(), captureInput())
      await writeProbeCapture({ runInTransaction }, captureInput())

      expect(heard).toEqual([1, 2, 0])
      expect(failedCaptureWrites('st_2')).toBe(1)
    })

    it.each([
      ['app gate off', { appGateOn: false }],
      ['story gate off', { storyGateOn: false }],
    ])('neither raises it nor moves the count with the %s', async (_label, gates) => {
      const { runInTransaction } = await seededDb()
      __setFailedCaptureWrites('st_1', 2)
      const heard = vi.fn()
      onCapturesChanged(heard)

      expect(await writeProbeCapture({ runInTransaction }, captureInput(gates))).toBe('gated')

      expect(heard).not.toHaveBeenCalled()
      expect(failedCaptureWrites('st_1')).toBe(2)
    })

    it('stays written when a listener throws, logs it and calls the next', async () => {
      const { runInTransaction } = await seededDb()
      const error = vi.spyOn(logger, 'error').mockImplementation(() => {})
      const next = vi.fn()
      onCapturesChanged(() => {
        throw new Error('listener boom')
      })
      onCapturesChanged(next)

      await expect(writeProbeCapture({ runInTransaction }, captureInput())).resolves.toBe('written')

      expect(next).toHaveBeenCalledTimes(1)
      expect(failedCaptureWrites('st_1')).toBe(0)
      expect(error).toHaveBeenCalledWith('memory.probe_capture_listener_failed', {
        error: 'listener boom',
      })
    })
  })
})
