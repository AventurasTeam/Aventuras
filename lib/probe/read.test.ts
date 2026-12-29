import type { DatabaseSync } from 'node:sqlite'

import { afterEach, describe, expect, it, vi } from 'vitest'

import { CAPTURE_VERSION, type DbCtx, type ProbeCapturePayload, type RowQuery } from '@/lib/db'
import { logger } from '@/lib/diagnostics'
import { RANKER_DEFAULTS, type RankerParams } from '@/lib/retrieval'
import { retrievalPartial } from '@/lib/retrieval/__tests__/outcome'
import { queryAllOf } from '@/lib/retrieval/__tests__/query-all'

import { captureInput, failureCapture, seededDb, successCapture } from './__tests__/fixtures'
import { CaptureDecodeError, compressPayload } from './compress'
import { buildCapturePayload } from './payload'
import {
  branchCapturesQuery,
  captureByActionQuery,
  captureExistsQuery,
  captureQuery,
  capturesForStoryQuery,
  clearCapturesForStoryOp,
  decodeCapture,
  decodeCaptureColumns,
  decodeCaptureListRow,
  decodeCaptureRef,
  decodeCaptures,
  decodeStoryCaptureTotals,
  deleteCaptureOp,
  latestCaptureForEntryQuery,
  readCaptureSummary,
  storyCaptureTotalsQuery,
  type CaptureColumns,
  type CaptureRef,
  type CaptureRefRow,
  type StoryCaptureTotals,
} from './read'
import { buildCaptureSummary } from './summary'
import { assertRankerParams } from './validate'
import { writeProbeCapture, type CaptureWriteInput } from './writer'

const jsonSize = (value: unknown): number => new TextEncoder().encode(JSON.stringify(value)).length

async function writeCaptures(
  runInTransaction: DbCtx['runInTransaction'],
  ...inputs: Partial<CaptureWriteInput>[]
): Promise<void> {
  for (const input of inputs)
    expect(await writeProbeCapture({ runInTransaction }, captureInput(input))).toBe('written')
}

async function listOf(sqlite: DatabaseSync, branchId: string): Promise<CaptureColumns[]> {
  const q = branchCapturesQuery(branchId)
  return (await queryAllOf(sqlite)(q.sql, q.params)).map((row) => decodeCaptureListRow(row))
}

async function totalsOf(sqlite: DatabaseSync, storyId: string): Promise<StoryCaptureTotals> {
  const q = storyCaptureTotalsQuery(storyId)
  return decodeStoryCaptureTotals(await queryAllOf(sqlite)(q.sql, q.params))
}

function blobSize(sqlite: DatabaseSync, branchId: string, id: string): number {
  const { payload } = sqlite
    .prepare('SELECT payload FROM probe_captures WHERE branch_id = ? AND id = ?')
    .get(branchId, id) as { payload: Uint8Array }
  return payload.byteLength
}

describe('capturesForStoryQuery', () => {
  it('reads captures for a story newest-first, across its branches', async () => {
    const { sqlite, runInTransaction } = await seededDb()
    await writeProbeCapture(
      { runInTransaction },
      captureInput({ id: 'pc_1', branchId: 'br_a', capturedAt: 1000 }),
    )
    await writeProbeCapture(
      { runInTransaction },
      captureInput({ id: 'pc_2', branchId: 'br_b', capturedAt: 2000 }),
    )

    const q = capturesForStoryQuery('st_1')
    const rows = (await queryAllOf(sqlite)(q.sql, q.params)).map((r) => decodeCapture(r))

    expect(rows.map((c) => c.id)).toEqual(['pc_2', 'pc_1'])
  })

  it('keeps existing captures readable after a gate flips off', async () => {
    const { sqlite, runInTransaction } = await seededDb()
    await writeProbeCapture({ runInTransaction }, captureInput())

    // Only new writes stop; removal is always explicit (probe.md → Scope).
    await writeProbeCapture({ runInTransaction }, captureInput({ id: 'pc_2', storyGateOn: false }))

    const q = capturesForStoryQuery('st_1')
    expect(await queryAllOf(sqlite)(q.sql, q.params)).toHaveLength(1)
  })

  it('does not read across into a second story', async () => {
    const { sqlite, runInTransaction } = await seededDb()
    await writeProbeCapture({ runInTransaction }, captureInput({ id: 'pc_1', branchId: 'br_a' }))
    await writeProbeCapture({ runInTransaction }, captureInput({ id: 'pc_2', branchId: 'br_c' }))

    const q = capturesForStoryQuery('st_1')
    const rows = (await queryAllOf(sqlite)(q.sql, q.params)).map((r) => decodeCapture(r))

    expect(rows.map((c) => c.id)).toEqual(['pc_1'])
  })
})

describe('decodeCapture', () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  it.each([
    ['a deep capture', successCapture(undefined, 'deep'), 'deep', null],
    [
      'a failed capture',
      failureCapture(
        { reason: 'call', detail: 'provider unreachable' },
        retrievalPartial({ stage: 'query_embed' }),
      ),
      'light',
      'call',
    ],
  ])('maps every field of %s to its own', async (_label, outcome, mode, reason) => {
    const { sqlite, runInTransaction } = await seededDb()
    const testInput = captureInput({
      id: 'pc_distinct',
      branchId: 'br_a',
      capturedAt: 4242,
      outcome,
    })
    await writeProbeCapture({ runInTransaction }, testInput)

    const q = capturesForStoryQuery('st_1')
    const [row] = await queryAllOf(sqlite)(q.sql, q.params)
    const decoded = decodeCapture(row)

    expect(decoded.id).toBe('pc_distinct')
    expect(decoded.branchId).toBe('br_a')
    expect(decoded.capturedAt).toBe(4242)
    expect(decoded.captureMode).toBe(mode)
    expect(decoded.failureReason).toBe(reason)
    // The blob as it sits on disk, which is what a capture costs the database.
    const { payload: storedBlob } = sqlite
      .prepare('SELECT payload FROM probe_captures WHERE id = ?')
      .get('pc_distinct') as { payload: Uint8Array }
    expect(decoded.storedSize).toBe(storedBlob.byteLength)
    expect(decoded.storedSize).not.toBe(jsonSize(buildCapturePayload(testInput)))
    expect(decoded.payload).toEqual(buildCapturePayload(testInput))
  })

  it('rejects a capture whose stored ranker params are out of range', async () => {
    const { sqlite, runInTransaction } = await seededDb()
    await writeProbeCapture(
      { runInTransaction },
      captureInput({ params: { ...RANKER_DEFAULTS, lambdaDiv: 0 } }),
    )

    const q = capturesForStoryQuery('st_1')
    const [row] = await queryAllOf(sqlite)(q.sql, q.params)

    expect(() => decodeCapture(row)).toThrow(/ranker param/i)
  })

  it("decodes each row's own payload, not a neighboring row's", async () => {
    const { sqlite, runInTransaction } = await seededDb()
    await writeProbeCapture(
      { runInTransaction },
      captureInput({ id: 'pc_1', branchId: 'br_a', targetEntryId: 'ent_a' }),
    )
    await writeProbeCapture(
      { runInTransaction },
      captureInput({ id: 'pc_2', branchId: 'br_b', targetEntryId: 'ent_b' }),
    )

    const q = capturesForStoryQuery('st_1')
    const rows = (await queryAllOf(sqlite)(q.sql, q.params)).map((r) => decodeCapture(r))

    expect(rows.find((c) => c.id === 'pc_1')?.payload.target_entry_id).toBe('ent_a')
    expect(rows.find((c) => c.id === 'pc_2')?.payload.target_entry_id).toBe('ent_b')
  })

  // Each container a consumer indexes into, dropped one at a time: a payload
  // that decodes but cannot be read is a corrupt row, and only a guard at this
  // boundary can classify it as one — replayType's `pools[type]` throws a raw
  // TypeError from inside the simulator instead.
  it.each<[string, (payload: Record<string, unknown>) => void, RegExp]>([
    ['params', (p) => delete p.params, /params/i],
    ['pools', (p) => delete p.pools, /pools/i],
    [
      'one pool',
      (p) => {
        delete (p.pools as Record<string, unknown>).happenings
      },
      /pools\.happenings/i,
    ],
    ['keyword_injections', (p) => delete p.keyword_injections, /keyword_injections/i],
    ['queries', (p) => delete p.queries, /queries/i],
    [
      'a query',
      (p) => {
        ;(p.queries as unknown[]).pop()
      },
      /queries/i,
    ],
  ])('rejects a payload missing %s, not a raw TypeError', (_field, corrupt, message) => {
    const corrupted = { ...buildCapturePayload(captureInput()) } as unknown as Record<
      string,
      unknown
    >
    corrupt(corrupted)
    const bytes = compressPayload(corrupted as unknown as ProbeCapturePayload)

    expect(() => decodeCapture(['pc_1', 'br_a', 1000, 'light', null, 100, bytes])).toThrow(message)
  })

  // replayType reads queries[i].source to pick each entry's blend weight, so an
  // element that is not an object carrying one dies inside the simulator unless
  // the shape guard classifies the row as corrupt here.
  it.each<[string, unknown, RegExp]>([
    ['null', null, /queries\[0\] must be an object/i],
    ['a bare string', 'user_action', /queries\[0\] must be an object/i],
    ['an object with no source', { text: '', token_count: 0 }, /queries\[0\]\.source/i],
  ])('rejects a capture whose first query entry is %s', (_label, entry, message) => {
    const payload = buildCapturePayload(captureInput())
    const bytes = compressPayload({
      ...payload,
      queries: [entry, ...payload.queries.slice(1)] as ProbeCapturePayload['queries'],
    })

    expect(() => decodeCapture(['pc_1', 'br_a', 1000, 'light', null, 100, bytes])).toThrow(message)
  })

  // blendSims reads sims[i] against the slot of queries[i], so a candidate whose
  // sims is not one number-or-null per query either throws raw inside the
  // simulator or scores NaN with nothing to mark it. NaN and Infinity are absent
  // here on purpose: the payload is JSON, which flattens both to null before a
  // capture is ever stored, so no such case can reach the guard.
  it.each<[string, unknown, RegExp]>([
    ['not an array', null, /pools\.entities\[0\]\.sims must be an array/i],
    ['one value short', [0.5, 0.5], /must carry one value per query/i],
    ['one value long', [0.5, 0.5, 0.5, 0.5], /must carry one value per query/i],
    ['a numeric string', [0.5, 0.5, '0.5'], /sims\[2\] must be a finite number or null/i],
    ['a boolean', [0.5, true, 0.5], /sims\[1\] must be a finite number or null/i],
  ])('rejects a capture whose first entity candidate has sims %s', (_label, sims, message) => {
    const payload = buildCapturePayload(captureInput())
    const [first, ...rest] = payload.pools.entities
    const bytes = compressPayload({
      ...payload,
      pools: {
        ...payload.pools,
        entities: [{ ...first, sims }, ...rest] as ProbeCapturePayload['pools']['entities'],
      },
    })

    expect(() => decodeCapture(['pc_1', 'br_a', 1000, 'light', null, 100, bytes])).toThrow(message)
  })

  it('accepts a candidate whose absent-query slots are null', () => {
    const payload = buildCapturePayload(captureInput())
    const [first, ...rest] = payload.pools.lore
    const bytes = compressPayload({
      ...payload,
      pools: { ...payload.pools, lore: [{ ...first, sims: [0.5, null, null] }, ...rest] },
    })

    expect(decodeCapture(['pc_1', 'br_a', 1000, 'light', null, 100, bytes]).id).toBe('pc_1')
  })

  it.each<[string, unknown, RegExp]>([
    ['a string', '0.5', /queries\[0\]\.redundancy must be a finite number or null/i],
    ['a boolean', true, /queries\[0\]\.redundancy must be a finite number or null/i],
  ])('rejects a capture whose first query has redundancy %s', (_label, redundancy, message) => {
    const payload = buildCapturePayload(captureInput())
    const [first, ...rest] = payload.queries
    const bytes = compressPayload({
      ...payload,
      queries: [{ ...first, redundancy }, ...rest] as ProbeCapturePayload['queries'],
    })

    expect(() => decodeCapture(['pc_1', 'br_a', 1000, 'light', null, 100, bytes])).toThrow(message)
  })

  it('rejects a capture whose first query has a non-numeric redundancy_k', () => {
    const payload = buildCapturePayload(captureInput())
    const [first, ...rest] = payload.queries
    const bytes = compressPayload({
      ...payload,
      queries: [{ ...first, redundancy_k: '400' }, ...rest] as ProbeCapturePayload['queries'],
    })

    expect(() => decodeCapture(['pc_1', 'br_a', 1000, 'light', null, 100, bytes])).toThrow(
      /queries\[0\]\.redundancy_k must be a finite number or null/i,
    )
  })

  it('rejects a payload that decodes to something other than an object', () => {
    const bytes = compressPayload('not a capture' as unknown as ProbeCapturePayload)

    expect(() => decodeCapture(['pc_1', 'br_a', 1000, 'light', null, 100, bytes])).toThrow(
      /must be an object/i,
    )
  })

  // One capture format: a payload from an older one has fields the current type
  // claims are present, so it is refused rather than decoded into a shape that
  // lies. The list reads summaries alone, so the row stays listed and deletable.
  it('refuses a capture written by an older format version', () => {
    const bytes = compressPayload({
      ...buildCapturePayload(captureInput()),
      capture_version: CAPTURE_VERSION - 1,
    })

    expect(() => decodeCapture(['pc_1', 'br_a', 1000, 'light', null, 100, bytes])).toThrow(
      /format version/i,
    )
  })

  // The version guard has to run before the params guard: a capture whose
  // tunables were renamed since otherwise reports as malformed rather than
  // as out of date, and only the second reading tells a reader what to do.
  it('refuses a v5 capture at the version check rather than on its stale weight keys', () => {
    const payload = buildCapturePayload(captureInput())
    const v5 = {
      ...payload,
      capture_version: 5,
      params: {
        ...payload.params,
        ranker: {
          ...RANKER_DEFAULTS,
          weights: { action: 0.35, digest: 0.35, prose: 0.3 },
        } as unknown as RankerParams,
      },
    }
    const bytes = compressPayload(v5)

    // Arms the trap: the stale weight keys really would throw on their own.
    expect(() => assertRankerParams(v5.params.ranker)).toThrow(/weights\.summary/)
    expect(() => decodeCapture(['pc_1', 'br_a', 1000, 'light', null, 100, bytes])).toThrow(
      /format version/i,
    )
  })

  // Tokenizer identity is not the capture format: it changes what
  // tokens_estimated counted, which only a re-price would notice.
  it('notes tokenizer drift at debug and still returns the capture', () => {
    const debug = vi.spyOn(logger, 'debug').mockImplementation(() => {})
    const warn = vi.spyOn(logger, 'warn').mockImplementation(() => {})
    const bytes = compressPayload({
      ...buildCapturePayload(captureInput()),
      tokenizer: { encoding: 'cl100k_base', version: '1' },
    })

    const decoded = decodeCapture(['pc_1', 'br_a', 1000, 'light', null, 100, bytes])

    expect(decoded.id).toBe('pc_1')
    expect(debug).toHaveBeenCalledWith(
      'memory.probe_capture_tokenizer_drift',
      expect.objectContaining({ id: 'pc_1', captured: 'cl100k_base@1' }),
    )
    expect(warn).not.toHaveBeenCalled()
  })
})

describe('decodeCaptures', () => {
  it('isolates a corrupt row instead of failing the whole list', async () => {
    const { sqlite, runInTransaction } = await seededDb()
    await writeProbeCapture({ runInTransaction }, captureInput({ id: 'pc_good', branchId: 'br_a' }))

    const q = capturesForStoryQuery('st_1')
    const [goodRow] = await queryAllOf(sqlite)(q.sql, q.params)
    const corrupted = { ...buildCapturePayload(captureInput()) } as Record<string, unknown>
    delete corrupted.params
    const bytes = compressPayload(corrupted as unknown as ProbeCapturePayload)
    const badRow = ['pc_bad', 'br_b', 999, 'light', null, 10, bytes]

    const result = decodeCaptures([goodRow, badRow])

    expect(result.ok.map((c) => c.id)).toEqual(['pc_good'])
    expect(result.corrupt).toEqual([{ id: 'pc_bad', branchId: 'br_b', error: expect.any(Error) }])
  })

  it('lists a capture whose payload no longer matches its checksum as corrupt, by id', () => {
    const payload = buildCapturePayload(captureInput({ entryNumber: 12 }))
    const changed = compressPayload({ ...payload, entry_number: 13 })
    const row = ['pc_flipped', 'br_a', 1000, 'light', null, changed.length, changed]
    expect(decodeCaptures([row]).ok).toHaveLength(1)

    changed.set(compressPayload(payload).subarray(-8, -4), changed.length - 8)
    const { ok, corrupt } = decodeCaptures([row])

    expect(ok).toEqual([])
    expect(corrupt).toEqual([
      { id: 'pc_flipped', branchId: 'br_a', error: expect.any(CaptureDecodeError) },
    ])
  })

  // Refusing an older format is safe only while its row stays listed and deletable. The row is
  // the writer's; only its payload is swapped, so the case outlives any column change.
  it('lists a version-7 capture as corrupt with its version, and its row deletes', async () => {
    const { sqlite, runInTransaction } = await seededDb()
    await writeProbeCapture({ runInTransaction }, captureInput({ id: 'pc_v7' }))
    const {
      failure_stage: _stage,
      failure_detail: _detail,
      ...current
    } = buildCapturePayload(captureInput({ id: 'pc_v7' }))
    const bytes = compressPayload({
      ...current,
      capture_version: 7,
    } as unknown as ProbeCapturePayload)
    sqlite
      .prepare('UPDATE probe_captures SET payload = ? WHERE branch_id = ? AND id = ?')
      .run(bytes, 'br_a', 'pc_v7')

    const q = capturesForStoryQuery('st_1')
    const { ok, corrupt } = decodeCaptures(await queryAllOf(sqlite)(q.sql, q.params))

    expect(ok).toEqual([])
    expect(corrupt.map((c) => [c.id, c.branchId])).toEqual([['pc_v7', 'br_a']])
    // The version reports, not the missing stage the shape guard would otherwise name.
    expect(corrupt[0].error.message).toBe(
      `capture pc_v7 is format version 7, expected ${CAPTURE_VERSION}`,
    )

    await runInTransaction([deleteCaptureOp('br_a', 'pc_v7')])
    expect(sqlite.prepare('SELECT count(*) AS n FROM probe_captures').get()).toMatchObject({
      n: 0,
    })
  })

  // Version 8 stored each vector as a number array, which the shape guard would blame on the row.
  it('refuses a version-8 deep capture by its version, not by its vectors', () => {
    const current = buildCapturePayload(
      captureInput({ outcome: successCapture(undefined, 'deep') }),
    )
    const [row] = current.pools.lore
    const v8 = {
      ...current,
      capture_version: 8,
      pools: { ...current.pools, lore: [{ ...row, vector: [1, 0] }] },
    }
    const bytes = compressPayload(v8 as unknown as ProbeCapturePayload)

    const { ok, corrupt } = decodeCaptures([['pc_v8', 'br_a', 1000, 'deep', null, 100, bytes]])

    expect(ok).toEqual([])
    expect(corrupt.map((c) => [c.id, c.error.message])).toEqual([
      ['pc_v8', `capture pc_v8 is format version 8, expected ${CAPTURE_VERSION}`],
    ])
  })
})

describe('deleteCaptureOp / clearCapturesForStoryOp', () => {
  it('deletes one capture and clears a story without touching another story', async () => {
    const { sqlite, runInTransaction } = await seededDb()
    await writeProbeCapture({ runInTransaction }, captureInput({ id: 'pc_1' }))
    await writeProbeCapture({ runInTransaction }, captureInput({ id: 'pc_2' }))
    await writeProbeCapture({ runInTransaction }, captureInput({ id: 'pc_3', branchId: 'br_c' }))

    await runInTransaction([deleteCaptureOp('br_a', 'pc_1')])
    expect(sqlite.prepare('SELECT count(*) AS n FROM probe_captures').get()).toMatchObject({ n: 2 })

    await runInTransaction([clearCapturesForStoryOp('st_1')])
    const left = sqlite.prepare('SELECT branch_id FROM probe_captures').all() as {
      branch_id: string
    }[]
    // The other story survives — a bare DELETE with no story predicate would not.
    expect(left.map((r) => r.branch_id)).toEqual(['br_c'])
  })

  it('scopes the delete to the given branch, not just the given id', async () => {
    const { sqlite, runInTransaction } = await seededDb()
    // The PK is composite (branch_id, id): two branches may legitimately hold
    // the same capture id.
    await writeProbeCapture({ runInTransaction }, captureInput({ id: 'pc_dup', branchId: 'br_a' }))
    await writeProbeCapture({ runInTransaction }, captureInput({ id: 'pc_dup', branchId: 'br_b' }))

    await runInTransaction([deleteCaptureOp('br_a', 'pc_dup')])

    const left = sqlite.prepare('SELECT branch_id FROM probe_captures').all() as {
      branch_id: string
    }[]
    expect(left.map((r) => r.branch_id)).toEqual(['br_b'])
  })
})

describe('branchCapturesQuery', () => {
  it('gives each column its own field, beside the size and the summary', async () => {
    const { sqlite, runInTransaction } = await seededDb()
    await writeCaptures(
      runInTransaction,
      {
        id: 'pc_deep',
        capturedAt: 4242,
        actionId: 'act_deep',
        targetEntryId: 'ent_deep',
        entryNumber: 14,
        chapterNumber: 3,
        userAction: 'Mira reads the tide marks.',
        outcome: successCapture(undefined, 'deep'),
      },
      {
        id: 'pc_failed',
        capturedAt: 4243,
        actionId: 'act_failed',
        targetEntryId: 'ent_failed',
        outcome: failureCapture(
          { reason: 'call', detail: 'provider unreachable' },
          retrievalPartial({ stage: 'query_embed' }),
        ),
      },
    )

    expect(await listOf(sqlite, 'br_a')).toEqual([
      {
        id: 'pc_failed',
        branchId: 'br_a',
        capturedAt: 4243,
        captureMode: 'light',
        failureReason: 'call',
        actionId: 'act_failed',
        targetEntryId: 'ent_failed',
        storedSize: blobSize(sqlite, 'br_a', 'pc_failed'),
        summary: {
          state: 'readable',
          summary: expect.objectContaining({
            failure_stage: 'query_embed',
            failure_detail: 'provider unreachable',
          }),
        },
      },
      {
        id: 'pc_deep',
        branchId: 'br_a',
        capturedAt: 4242,
        captureMode: 'deep',
        failureReason: null,
        actionId: 'act_deep',
        targetEntryId: 'ent_deep',
        storedSize: blobSize(sqlite, 'br_a', 'pc_deep'),
        summary: {
          state: 'readable',
          summary: expect.objectContaining({
            entry_number: 14,
            chapter_number: 3,
            action_excerpt: 'Mira reads the tide marks.',
            failure_stage: null,
            failure_detail: null,
          }),
        },
      },
    ])
  })

  it("holds the branch's rows alone, newest first, a tie by id", async () => {
    const { sqlite, runInTransaction } = await seededDb()
    await writeCaptures(
      runInTransaction,
      { id: 'pc_b', capturedAt: 2000 },
      { id: 'pc_new', capturedAt: 3000 },
      { id: 'pc_old', capturedAt: 1000 },
      { id: 'pc_a', capturedAt: 2000 },
      { id: 'pc_fork', branchId: 'br_b', capturedAt: 2500 },
      { id: 'pc_other', branchId: 'br_c', capturedAt: 2500 },
    )

    expect((await listOf(sqlite, 'br_a')).map(({ id }) => id)).toEqual([
      'pc_new',
      'pc_b',
      'pc_a',
      'pc_old',
    ])
  })

  it('names the payload only to measure it', () => {
    const { sql } = branchCapturesQuery('br_a')

    expect(sql).toContain('length(payload)')
    expect(sql.replaceAll('length(payload)', '')).not.toContain('payload')
    expect(sql).not.toContain('*')
  })

  it('lists a row with no payload at size 0', async () => {
    const { sqlite, runInTransaction } = await seededDb()
    await writeCaptures(runInTransaction, { id: 'pc_1' })
    sqlite.exec('UPDATE probe_captures SET payload = NULL')

    expect(await listOf(sqlite, 'br_a')).toMatchObject([
      { id: 'pc_1', storedSize: 0, summary: { state: 'readable' } },
    ])
  })

  it('reads a damaged and an older summary as such, every other value as it was', async () => {
    const { sqlite, runInTransaction } = await seededDb()
    await writeCaptures(
      runInTransaction,
      { id: 'pc_1', capturedAt: 1000 },
      { id: 'pc_text', capturedAt: 2000 },
      { id: 'pc_missing', capturedAt: 3000 },
      { id: 'pc_older', capturedAt: 4000 },
      { id: 'pc_5', capturedAt: 5000 },
    )
    const before = await listOf(sqlite, 'br_a')
    sqlite.exec(`
      UPDATE probe_captures SET summary = '{"capture_version":' WHERE id = 'pc_text';
      UPDATE probe_captures SET summary = json_remove(summary, '$.tokens_used')
        WHERE id = 'pc_missing';
      UPDATE probe_captures
        SET summary = json_set(json_remove(summary, '$.seated'),
                               '$.capture_version', ${CAPTURE_VERSION - 1})
        WHERE id = 'pc_older';
    `)

    const after = await listOf(sqlite, 'br_a')

    expect(after.map(({ id, summary }) => [id, summary.state])).toEqual([
      ['pc_5', 'readable'],
      // It lacks a field today's schema requires too, and still reads as older.
      ['pc_older', 'older-version'],
      ['pc_missing', 'damaged'],
      ['pc_text', 'damaged'],
      ['pc_1', 'readable'],
    ])
    expect([after[0], after[4]]).toEqual([before[0], before[4]])
    const columns = (rows: CaptureColumns[]) => rows.map(({ summary, ...rest }) => rest)
    expect(columns(after)).toEqual(columns(before))
  })

  it.each([
    ['null', 'null'],
    ['an array', '[]'],
    ['a number', '42'],
    ['a string', '"x"'],
    ['an object with no version', '{"entry_number":4}'],
    ['an object whose version is a string', `{"capture_version":"${CAPTURE_VERSION}"}`],
  ])(
    'reads a summary that is %s as damaged, beside good rows left as they were',
    async (_label, text) => {
      const { sqlite, runInTransaction } = await seededDb()
      await writeCaptures(
        runInTransaction,
        { id: 'pc_1', capturedAt: 1000 },
        { id: 'pc_bad', capturedAt: 2000 },
        { id: 'pc_3', capturedAt: 3000 },
      )
      const before = await listOf(sqlite, 'br_a')
      sqlite.prepare("UPDATE probe_captures SET summary = ? WHERE id = 'pc_bad'").run(text)

      expect(await listOf(sqlite, 'br_a')).toEqual([
        before[0],
        { ...before[1], summary: { state: 'damaged', reason: expect.any(String) } },
        before[2],
      ])
    },
  )
})

describe('readCaptureSummary', () => {
  const WORDS = 'Aria reaches for the locked drawer.'
  const stored = (over: Record<string, unknown>) =>
    JSON.stringify({ ...buildCaptureSummary(buildCapturePayload(captureInput())), ...over })

  it('reads the summary the cases below damage', () => {
    expect(readCaptureSummary(stored({ action_excerpt: WORDS }))).toMatchObject({
      state: 'readable',
      summary: { action_excerpt: WORDS },
    })
  })

  // The reason is logged, and a parser's own message quotes the text it stopped at.
  it.each<[string, unknown, string]>([
    ['null', null, 'not-text'],
    ['undefined', undefined, 'not-text'],
    ['bytes', new Uint8Array([123, 125]), 'not-text'],
    ['text that ends early', stored({ action_excerpt: WORDS }).slice(0, -5), 'bad-json'],
    ['words alone', WORDS, 'bad-json'],
    ['a list', JSON.stringify([WORDS]), 'not-an-object'],
    ['JSON null', 'null', 'not-an-object'],
    ['an object with no version', stored({ capture_version: undefined }), 'no-version'],
    ['one refused field', stored({ tokens_used: WORDS }), 'tokens_used'],
    [
      'several, some inside another',
      stored({ chapter_number: undefined, seated: { entities: 1, lore: WORDS } }),
      'chapter_number,seated.lore,seated.happenings,seated.threads,seated.chapters',
    ],
    ['a failure with no detail', stored({ failure_stage: 'resolve' }), 'failure_stage'],
    ['a stage it does not know', stored({ failure_stage: WORDS }), 'failure_stage'],
  ])('reads %s as damaged and says why, in none of its words', (_label, text, reason) => {
    expect(readCaptureSummary(text)).toEqual({ state: 'damaged', reason })
  })
})

describe('storyCaptureTotalsQuery', () => {
  it("counts the story's rows and bytes by branch, with its oldest and newest pointers", async () => {
    const { sqlite, runInTransaction } = await seededDb()
    await writeCaptures(
      runInTransaction,
      { id: 'pc_1', branchId: 'br_b', capturedAt: 1000, entryNumber: 14, chapterNumber: 3 },
      {
        id: 'pc_2',
        branchId: 'br_a',
        capturedAt: 2000,
        entryNumber: 20,
        chapterNumber: 4,
        outcome: successCapture(undefined, 'deep'),
      },
      { id: 'pc_3', branchId: 'br_a', capturedAt: 3000, entryNumber: 46, chapterNumber: 5 },
      // Another story's: one older and one newer than all of these.
      { id: 'pc_4', branchId: 'br_c', capturedAt: 1, entryNumber: 1, chapterNumber: 1 },
      { id: 'pc_5', branchId: 'br_c', capturedAt: 9000, entryNumber: 99, chapterNumber: 9 },
    )
    const onA = blobSize(sqlite, 'br_a', 'pc_2') + blobSize(sqlite, 'br_a', 'pc_3')
    const onB = blobSize(sqlite, 'br_b', 'pc_1')

    expect(await totalsOf(sqlite, 'st_1')).toEqual({
      count: 3,
      storedBytes: onA + onB,
      byBranch: new Map([
        ['br_a', { count: 2, storedBytes: onA }],
        ['br_b', { count: 1, storedBytes: onB }],
      ]),
      oldest: { chapterNumber: 3, entryNumber: 14 },
      newest: { chapterNumber: 5, entryNumber: 46 },
    })
  })

  it('reads a story with no captures as nothing', async () => {
    const { sqlite, runInTransaction } = await seededDb()
    await writeCaptures(runInTransaction, { id: 'pc_1', branchId: 'br_a' })

    expect(await totalsOf(sqlite, 'st_2')).toEqual({
      count: 0,
      storedBytes: 0,
      byBranch: new Map(),
      oldest: null,
      newest: null,
    })
  })

  it('counts a row with no payload, at no bytes', async () => {
    const { sqlite, runInTransaction } = await seededDb()
    await writeCaptures(
      runInTransaction,
      { id: 'pc_1', branchId: 'br_a' },
      { id: 'pc_2', branchId: 'br_b' },
    )
    sqlite.exec("UPDATE probe_captures SET payload = NULL WHERE id = 'pc_2'")
    const onA = blobSize(sqlite, 'br_a', 'pc_1')

    expect(await totalsOf(sqlite, 'st_1')).toMatchObject({
      count: 2,
      storedBytes: onA,
      byBranch: new Map([
        ['br_a', { count: 1, storedBytes: onA }],
        ['br_b', { count: 1, storedBytes: 0 }],
      ]),
    })
  })

  it.each([
    ["isn't JSON", `'not json'`],
    ['is of another version', `json_set(summary, '$.capture_version', ${CAPTURE_VERSION - 1})`],
  ])('leaves out the oldest pointer when its summary %s', async (_label, damage) => {
    const { sqlite, runInTransaction } = await seededDb()
    await writeCaptures(
      runInTransaction,
      { id: 'pc_1', capturedAt: 1000, entryNumber: 14, chapterNumber: 3 },
      { id: 'pc_2', capturedAt: 2000, entryNumber: 20, chapterNumber: 4 },
      { id: 'pc_3', capturedAt: 3000, entryNumber: 46, chapterNumber: 5 },
    )
    sqlite.exec(`UPDATE probe_captures SET summary = ${damage} WHERE id = 'pc_1'`)

    expect(await totalsOf(sqlite, 'st_1')).toMatchObject({
      count: 3,
      oldest: null,
      newest: { chapterNumber: 5, entryNumber: 46 },
    })
  })
})

describe('captureQuery', () => {
  it('gives one row that both decoders read, its branch told apart from the same id elsewhere', async () => {
    const { sqlite, runInTransaction } = await seededDb()
    const input = captureInput({
      id: 'pc_dup',
      branchId: 'br_a',
      capturedAt: 4242,
      actionId: 'act_a',
      targetEntryId: 'ent_a',
      entryNumber: 46,
      outcome: successCapture(undefined, 'deep'),
    })
    await writeCaptures(runInTransaction, input, {
      id: 'pc_dup',
      branchId: 'br_b',
      actionId: 'act_b',
      targetEntryId: 'ent_b',
    })

    const q = captureQuery('br_a', 'pc_dup')
    const rows = await queryAllOf(sqlite)(q.sql, q.params)

    expect(rows).toHaveLength(1)
    expect(decodeCapture(rows[0])).toEqual({
      id: 'pc_dup',
      branchId: 'br_a',
      capturedAt: 4242,
      captureMode: 'deep',
      failureReason: null,
      storedSize: blobSize(sqlite, 'br_a', 'pc_dup'),
      payload: buildCapturePayload(input),
    })
    const columns = decodeCaptureColumns(rows[0])
    expect(columns).toMatchObject({
      actionId: 'act_a',
      targetEntryId: 'ent_a',
      summary: { state: 'readable', summary: { entry_number: 46 } },
    })
    // The list's row for the same capture, field for field.
    expect([columns]).toEqual(await listOf(sqlite, 'br_a'))
  })

  it('gives no row for a capture that is gone', async () => {
    const { sqlite, runInTransaction } = await seededDb()
    await writeCaptures(runInTransaction, { id: 'pc_1', branchId: 'br_a' })

    const q = captureQuery('br_a', 'pc_gone')

    expect(await queryAllOf(sqlite)(q.sql, q.params)).toEqual([])
  })

  it('keeps the columns of a row with no payload, which decodeCapture refuses', async () => {
    const { sqlite, runInTransaction } = await seededDb()
    await writeCaptures(runInTransaction, { id: 'pc_1', actionId: 'act_a' })
    sqlite.exec('UPDATE probe_captures SET payload = NULL')

    const q = captureQuery('br_a', 'pc_1')
    const [row] = await queryAllOf(sqlite)(q.sql, q.params)

    expect(decodeCaptureColumns(row)).toMatchObject({ actionId: 'act_a', storedSize: 0 })
    expect(() => decodeCapture(row)).toThrow(CaptureDecodeError)
  })
})

describe('captureExistsQuery', () => {
  it('finds a row by its branch and id, and not by its id on another branch', async () => {
    const { sqlite, runInTransaction } = await seededDb()
    await writeCaptures(runInTransaction, { id: 'pc_1', branchId: 'br_a' })
    const exists = async (branchId: string, id: string): Promise<boolean> => {
      const q = captureExistsQuery(branchId, id)
      return (await queryAllOf(sqlite)(q.sql, q.params)).length > 0
    }

    expect(await exists('br_a', 'pc_1')).toBe(true)
    expect(await exists('br_b', 'pc_1')).toBe(false)
    expect(await exists('br_a', 'pc_2')).toBe(false)
  })
})

async function refOf(sqlite: DatabaseSync, { sql, params }: RowQuery): Promise<CaptureRef | null> {
  const rows: readonly (readonly unknown[])[] = await queryAllOf(sqlite)(sql, params)
  expect(rows.length).toBeLessThanOrEqual(1)
  const row = rows.at(0)
  return row === undefined ? null : decodeCaptureRef(row as CaptureRefRow)
}

describe('captureByActionQuery', () => {
  // The caller asks by its story, so a fork's reader reaches the capture its parent holds.
  it("finds the capture on whichever of the story's branches took it", async () => {
    const { sqlite, runInTransaction } = await seededDb()
    await writeCaptures(
      runInTransaction,
      {
        id: 'pc_parent',
        branchId: 'br_a',
        actionId: 'act_47',
        targetEntryId: 'ent_46',
        capturedAt: 1000,
      },
      { id: 'pc_fork', branchId: 'br_b', actionId: 'act_49', capturedAt: 2000 },
    )

    expect(await refOf(sqlite, captureByActionQuery('st_1', 'act_47'))).toEqual({
      branchId: 'br_a',
      id: 'pc_parent',
      targetEntryId: 'ent_46',
    })
    expect(await refOf(sqlite, captureByActionQuery('st_1', 'act_none'))).toBeNull()
  })

  // data-model.md → Story duplicate. br_c is st_2's, as a duplicate's branch is.
  it("finds nothing for a duplicated story, whose log repeats its source's action ids", async () => {
    const { sqlite, runInTransaction } = await seededDb()
    await writeCaptures(runInTransaction, { id: 'pc_1', branchId: 'br_a', actionId: 'act_47' })

    expect(await refOf(sqlite, captureByActionQuery('st_2', 'act_47'))).toBeNull()
    expect(await refOf(sqlite, captureByActionQuery('st_1', 'act_47'))).toMatchObject({
      id: 'pc_1',
    })
  })

  // The winning id is on the branch the index reads second, so scan order can't stand in for it.
  it('gives the newest, a tie by id', async () => {
    const { sqlite, runInTransaction } = await seededDb()
    await writeCaptures(
      runInTransaction,
      { id: 'pc_a', branchId: 'br_a', capturedAt: 2000 },
      { id: 'pc_old', branchId: 'br_a', capturedAt: 1000 },
      { id: 'pc_b', branchId: 'br_b', capturedAt: 2000 },
    )

    expect(await refOf(sqlite, captureByActionQuery('st_1', 'act_1'))).toMatchObject({
      id: 'pc_b',
    })
  })
})

describe('latestCaptureForEntryQuery', () => {
  // The clock was set back between the two takes.
  it("gives the last written of the entry's takes, on its own branch alone", async () => {
    const { sqlite, runInTransaction } = await seededDb()
    await writeCaptures(
      runInTransaction,
      { id: 'pc_first', targetEntryId: 'ent_46', actionId: 'act_1', capturedAt: 2000 },
      { id: 'pc_again', targetEntryId: 'ent_46', actionId: 'act_2', capturedAt: 1000 },
      { id: 'pc_later', targetEntryId: 'ent_48', actionId: 'act_3', capturedAt: 4000 },
      { id: 'pc_fork', branchId: 'br_b', targetEntryId: 'ent_46', capturedAt: 3000 },
    )

    expect(await refOf(sqlite, latestCaptureForEntryQuery('br_a', 'ent_46'))).toEqual({
      branchId: 'br_a',
      id: 'pc_again',
      targetEntryId: 'ent_46',
    })
    expect(await refOf(sqlite, latestCaptureForEntryQuery('br_b', 'ent_46'))).toMatchObject({
      branchId: 'br_b',
      id: 'pc_fork',
    })
    expect(await refOf(sqlite, latestCaptureForEntryQuery('br_a', 'ent_none'))).toBeNull()
  })
})

describe.each([
  { read: 'by its action', query: () => captureByActionQuery('st_1', 'act_47') },
  { read: 'by its entry', query: () => latestCaptureForEntryQuery('br_a', 'ent_46') },
])('a capture looked up $read', ({ query }) => {
  it.each([
    ["isn't JSON", `'not json'`],
    ['is of another version', `json_set(summary, '$.capture_version', ${CAPTURE_VERSION - 1})`],
  ])('is found when its summary %s', async (_label, summary) => {
    const { sqlite, runInTransaction } = await seededDb()
    await writeCaptures(runInTransaction, {
      id: 'pc_1',
      actionId: 'act_47',
      targetEntryId: 'ent_46',
    })
    sqlite.exec(`UPDATE probe_captures SET summary = ${summary}`)

    expect(await refOf(sqlite, query())).toEqual({
      branchId: 'br_a',
      id: 'pc_1',
      targetEntryId: 'ent_46',
    })
  })

  it('costs no read of its payload or its summary', () => {
    const { sql } = query()

    expect(sql).not.toContain('payload')
    expect(sql).not.toContain('summary')
    expect(sql).not.toContain('*')
  })
})

describe('decodeCaptureRef', () => {
  // Its parameter's type rules them out; a cast at a call site wouldn't.
  it("refuses the list's row and captureQuery's", async () => {
    const { sqlite, runInTransaction } = await seededDb()
    await writeCaptures(runInTransaction, { id: 'pc_1', branchId: 'br_a' })

    for (const { sql, params } of [branchCapturesQuery('br_a'), captureQuery('br_a', 'pc_1')]) {
      const [row] = await queryAllOf(sqlite)(sql, params)
      expect(() => decodeCaptureRef(row as unknown as CaptureRefRow)).toThrow(/capture ref row/)
    }
  })

  it('refuses a longer row, though it starts with three strings', () => {
    const row = ['br_a', 'pc_1', 'ent_1', 'act_1']

    expect(() => decodeCaptureRef(row as unknown as CaptureRefRow)).toThrow(/capture ref row/)
  })

  it.each([
    ['branch', [1, 'pc_1', 'ent_1']],
    ['id', ['br_a', null, 'ent_1']],
    ['target entry', ['br_a', 'pc_1', 1000]],
  ])('refuses a row whose %s is no string', (_label, row) => {
    expect(() => decodeCaptureRef(row as unknown as CaptureRefRow)).toThrow(/capture ref row/)
  })
})
