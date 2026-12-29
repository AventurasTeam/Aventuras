import type { CaptureFailureReason, ProbeCapturePayload, RowQuery, SqlOp } from '@/lib/db'
import { CAPTURE_VERSION, rowQuery } from '@/lib/db'
import { logger } from '@/lib/diagnostics'
import { TOKENIZER_IDENTITY } from '@/lib/retrieval'

import { decompressPayload } from './compress'
import { captureSummarySchema, type CaptureSummary } from './summary'
import { assertCaptureShape, assertRankerParams } from './validate'

export type CorruptCapture = { id: string; branchId: string; error: Error }

export type StoredCapture = {
  id: string
  branchId: string
  capturedAt: number
  captureMode: ProbeCapturePayload['capture_mode']
  failureReason: CaptureFailureReason | null
  /** The stored blob's size in bytes, `length(payload)`. */
  storedSize: number
  payload: ProbeCapturePayload
}

export type CaptureSummaryRead =
  | { state: 'readable'; summary: CaptureSummary }
  | { state: 'older-version' }
  /** `reason`, for the log: a fixed word or the refused fields' paths, never the summary's text. */
  | { state: 'damaged'; reason: string }

/** A capture's row without its payload. */
export type CaptureColumns = {
  id: string
  branchId: string
  capturedAt: number
  captureMode: ProbeCapturePayload['capture_mode']
  failureReason: CaptureFailureReason | null
  actionId: string
  targetEntryId: string
  /** `length(payload)`; 0 for a row with none. */
  storedSize: number
  summary: CaptureSummaryRead
}

export type CapturePointer = { chapterNumber: number; entryNumber: number }

/** Where a capture is, without its payload or summary. */
export type CaptureRef = { branchId: string; id: string; targetEntryId: string }

export type CaptureRefRow = readonly [branchId: unknown, id: unknown, targetEntryId: unknown]

export type StoryCaptureTotals = {
  count: number
  storedBytes: number
  /** A branch with no captures has no entry. */
  byBranch: ReadonlyMap<string, { count: number; storedBytes: number }>
  /** Null with no captures, or when that capture's summary can't be read. */
  oldest: CapturePointer | null
  newest: CapturePointer | null
}

/** Newest first. Story-scoped, matching the per-story cap the writer enforces. */
export function capturesForStoryQuery(storyId: string): RowQuery {
  return rowQuery(
    `SELECT pc.id, pc.branch_id, pc.captured_at, pc.capture_mode, pc.failure_reason,
            length(pc.payload) AS stored_size, pc.payload
       FROM probe_captures pc
       JOIN branches b ON b.id = pc.branch_id
      WHERE b.story_id = ?
      ORDER BY pc.captured_at DESC, pc.id DESC`,
    [storyId],
  )
}

// A stale version throws: there is one capture format, and a payload written by an
// older one has fields the current type says are present. The list reads summaries
// alone, so a refused row stays listed and deletable.
//
// Runs ahead of the shape guard — an older capture's newly-added fields would otherwise
// bury the real cause. A non-object isn't a version problem; that's assertCaptureShape's job.
function assertCaptureVersion(id: string, payload: unknown): void {
  if (typeof payload !== 'object' || payload === null) return
  const version = (payload as Partial<ProbeCapturePayload>).capture_version
  if (version !== CAPTURE_VERSION) {
    throw new Error(`capture ${id} is format version ${version}, expected ${CAPTURE_VERSION}`)
  }
}

// Debug, not a warning: drift invalidates nothing. It makes tokens_estimated a count from a
// different vocabulary, which only a re-price would notice.
function logTokenizerDrift(id: string, payload: ProbeCapturePayload): void {
  const tokenizer = payload.tokenizer
  const stored =
    tokenizer === undefined || tokenizer === null
      ? null
      : `${tokenizer.encoding}@${tokenizer.version}`
  const current = `${TOKENIZER_IDENTITY.encoding}@${TOKENIZER_IDENTITY.version}`
  if (stored !== current) {
    logger.debug('memory.probe_capture_tokenizer_drift', { id, captured: stored, current })
  }
}

/**
 * `row` must be a positional value-array matching captureQuery's first seven
 * columns: id, branch_id, captured_at, capture_mode, failure_reason,
 * stored_size, payload. An object-row caller must normalize to that shape
 * first (see lib/db/runtime/exec.ts). The one place a stored capture
 * re-enters the ranker's world, so the shape and params guards run here.
 */
export function decodeCapture(row: readonly unknown[]): StoredCapture {
  const [id, branchId, capturedAt, captureMode, failureReason, storedSize, payloadBytes] = row as [
    string,
    string,
    number,
    ProbeCapturePayload['capture_mode'],
    CaptureFailureReason | null,
    number,
    Uint8Array,
  ]
  const decoded = decompressPayload(payloadBytes)
  // First of the three guards: a stale capture reports as stale, not as a missing
  // field or as the malformed ranker params a since-renamed tunable leaves it holding.
  assertCaptureVersion(id, decoded)
  assertCaptureShape(decoded)
  logTokenizerDrift(id, decoded)
  assertRankerParams(decoded.params.ranker)
  return { id, branchId, capturedAt, captureMode, failureReason, storedSize, payload: decoded }
}

/**
 * `decodeCapture` over many rows, a bad row set apart from the good ones. `decodeCapture` itself
 * throws: an opened capture that is damaged has to say so.
 */
export function decodeCaptures(rows: readonly (readonly unknown[])[]): {
  ok: StoredCapture[]
  corrupt: CorruptCapture[]
} {
  const ok: StoredCapture[] = []
  const corrupt: CorruptCapture[] = []
  for (const row of rows) {
    try {
      ok.push(decodeCapture(row))
    } catch (error) {
      const [id, branchId] = row as [string, string]
      corrupt.push({
        id,
        branchId,
        error: error instanceof Error ? error : new Error(String(error)),
      })
    }
  }
  return { ok, corrupt }
}

const damaged = (reason: string): CaptureSummaryRead => ({ state: 'damaged', reason })

/** A `summary` column as read. Never throws, so one bad row can't fail a list. */
export function readCaptureSummary(text: unknown): CaptureSummaryRead {
  if (typeof text !== 'string') return damaged('not-text')
  let value: unknown
  try {
    value = JSON.parse(text)
  } catch {
    return damaged('bad-json')
  }
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return damaged('not-an-object')
  }
  // Ahead of the schema: an older format may lack a field it requires, and would read as damage.
  const version: unknown = (value as Record<string, unknown>).capture_version
  if (typeof version !== 'number') return damaged('no-version')
  if (version !== CAPTURE_VERSION) return { state: 'older-version' }
  const parsed = captureSummarySchema.safeParse(value)
  if (parsed.success) return { state: 'readable', summary: parsed.data }
  // The two failure fields are refused as a pair, on no path of their own.
  const paths = parsed.error.issues.map(({ path }) => path.join('.') || 'failure_stage')
  return damaged(paths.join(','))
}

/** One branch's captures, newest first, for `decodeCaptureListRow`. Reads no payload. */
export function branchCapturesQuery(branchId: string): RowQuery {
  return rowQuery(
    `SELECT id, branch_id, captured_at, capture_mode, failure_reason, action_id, target_entry_id,
            coalesce(length(payload), 0) AS stored_size, summary
       FROM probe_captures
      WHERE branch_id = ?
      ORDER BY captured_at DESC, id DESC`,
    [branchId],
  )
}

export function decodeCaptureListRow(row: readonly unknown[]): CaptureColumns {
  const [
    id,
    branchId,
    capturedAt,
    captureMode,
    failureReason,
    actionId,
    targetEntryId,
    storedSize,
    summary,
  ] = row as [
    string,
    string,
    number,
    ProbeCapturePayload['capture_mode'],
    CaptureFailureReason | null,
    string,
    string,
    number,
    unknown,
  ]
  return {
    id,
    branchId,
    capturedAt,
    captureMode,
    failureReason,
    actionId,
    targetEntryId,
    storedSize,
    summary: readCaptureSummary(summary),
  }
}

/**
 * The story's captures and stored bytes by branch, for `decodeStoryCaptureTotals`. The story's
 * oldest and newest summaries repeat on every row.
 */
export function storyCaptureTotalsQuery(storyId: string): RowQuery {
  // IN rather than a join to branches, which walks every story's captures.
  const ofStory = 'IN (SELECT id FROM branches WHERE story_id = ?)'
  return rowQuery(
    `SELECT pc.branch_id, count(*) AS capture_count,
            coalesce(sum(length(pc.payload)), 0) AS stored_bytes,
            (SELECT o.summary FROM probe_captures o WHERE o.branch_id ${ofStory}
              ORDER BY o.captured_at, o.id LIMIT 1) AS oldest_summary,
            (SELECT n.summary FROM probe_captures n WHERE n.branch_id ${ofStory}
              ORDER BY n.captured_at DESC, n.id DESC LIMIT 1) AS newest_summary
       FROM probe_captures pc
      WHERE pc.branch_id ${ofStory}
      GROUP BY pc.branch_id`,
    [storyId, storyId, storyId],
  )
}

function pointerOf(summary: unknown): CapturePointer | null {
  const read = readCaptureSummary(summary)
  return read.state === 'readable'
    ? { chapterNumber: read.summary.chapter_number, entryNumber: read.summary.entry_number }
    : null
}

/** `rows` as `storyCaptureTotalsQuery` returns them; none for a story with no captures. */
export function decodeStoryCaptureTotals(
  rows: readonly (readonly unknown[])[],
): StoryCaptureTotals {
  const byBranch = new Map<string, { count: number; storedBytes: number }>()
  let count = 0
  let storedBytes = 0
  for (const row of rows) {
    const [branchId, branchCount, branchBytes] = row as [string, number, number]
    byBranch.set(branchId, { count: branchCount, storedBytes: branchBytes })
    count += branchCount
    storedBytes += branchBytes
  }
  const [, , , oldest, newest] = rows[0] ?? []
  return { count, storedBytes, byBranch, oldest: pointerOf(oldest), newest: pointerOf(newest) }
}

/**
 * One capture: the seven columns `decodeCapture` reads, in its order, then the three
 * `decodeCaptureColumns` adds.
 */
export function captureQuery(branchId: string, id: string): RowQuery {
  return rowQuery(
    `SELECT id, branch_id, captured_at, capture_mode, failure_reason,
            length(payload) AS stored_size, payload, summary, action_id, target_entry_id
       FROM probe_captures
      WHERE branch_id = ? AND id = ?`,
    [branchId, id],
  )
}

/** For a `captureQuery` row; `decodeCapture` reads the same row's first seven positions. */
export function decodeCaptureColumns(row: readonly unknown[]): CaptureColumns {
  const [
    id,
    branchId,
    capturedAt,
    captureMode,
    failureReason,
    storedSize,
    ,
    summary,
    actionId,
    targetEntryId,
  ] = row as [
    string,
    string,
    number,
    ProbeCapturePayload['capture_mode'],
    CaptureFailureReason | null,
    number | null,
    unknown,
    unknown,
    string,
    string,
  ]
  return {
    id,
    branchId,
    capturedAt,
    captureMode,
    failureReason,
    actionId,
    targetEntryId,
    storedSize: storedSize ?? 0,
    summary: readCaptureSummary(summary),
  }
}

/** A row when the capture is still stored, and none when it isn't. */
export function captureExistsQuery(branchId: string, id: string): RowQuery {
  // Not `SELECT 1`: native rebuilds a row by its column names, which can't be numeric.
  return rowQuery('SELECT id FROM probe_captures WHERE branch_id = ? AND id = ?', [branchId, id])
}

/** The newest capture of the story's branches taken under `actionId`, for `decodeCaptureRef`. */
export function captureByActionQuery(storyId: string, actionId: string): RowQuery {
  // By story: a duplicate repeats its source's action ids and holds none of its captures.
  return rowQuery(
    `SELECT branch_id, id, target_entry_id
       FROM probe_captures
      WHERE branch_id IN (SELECT id FROM branches WHERE story_id = ?) AND action_id = ?
      ORDER BY captured_at DESC, id DESC
      LIMIT 1`,
    [storyId, actionId],
  )
}

/**
 * The last capture written on `branchId` whose target is `targetEntryId`, for `decodeCaptureRef`.
 * By rowid, as the writer evicts: a clock set back must not hide the take just made.
 */
export function latestCaptureForEntryQuery(branchId: string, targetEntryId: string): RowQuery {
  return rowQuery(
    `SELECT branch_id, id, target_entry_id
       FROM probe_captures
      WHERE branch_id = ? AND target_entry_id = ?
      ORDER BY rowid DESC
      LIMIT 1`,
    [branchId, targetEntryId],
  )
}

/** Throws on a row that isn't three strings, as another query's is. */
export function decodeCaptureRef(row: CaptureRefRow): CaptureRef {
  const [branchId, id, targetEntryId] = row
  if (
    row.length !== 3 ||
    typeof branchId !== 'string' ||
    typeof id !== 'string' ||
    typeof targetEntryId !== 'string'
  ) {
    throw new Error('not a capture ref row: it must be its branch, id and target entry, as strings')
  }
  return { branchId, id, targetEntryId }
}

/**
 * Direct deletes, never delta-logged: probe_captures is absent from
 * deltas.target_table, and a delta-logged capture would mean rollback unwinds
 * probe data, the opposite of what a tuner wants (probe.md → Schema delta).
 * Returned as ops, not executed: a delete is user-initiated, so its failure
 * must surface to the caller directly, unlike the writer's swallow-and-log.
 */
export function deleteCaptureOp(branchId: string, id: string): SqlOp {
  return {
    sql: 'DELETE FROM probe_captures WHERE branch_id = ? AND id = ?',
    params: [branchId, id],
  }
}

export function clearCapturesForStoryOp(storyId: string): SqlOp {
  return {
    sql: `DELETE FROM probe_captures WHERE branch_id IN (SELECT id FROM branches WHERE story_id = ?)`,
    params: [storyId],
  }
}
