import { CAPTURE_VERSION } from '@/lib/db'
import {
  captureSummarySchema,
  type CaptureColumns,
  type CaptureSummary,
  type CaptureSummaryRead,
} from '@/lib/probe'

// Local time, so the clock text is a literal in every zone.
const onThe22nd = (hours: number, minutes: number, seconds: number): number =>
  new Date(2026, 11, 22, hours, minutes, seconds).getTime()

const seatedEach = (count: number): CaptureSummary['seated'] => ({
  entities: count,
  lore: count,
  happenings: count,
  threads: count,
  chapters: count,
})

const SUMMARY: CaptureSummary = {
  capture_version: CAPTURE_VERSION,
  entry_number: 46,
  chapter_number: 4,
  action_excerpt: 'Aria reaches for the locked drawer, hesitates, and looks up at Kael.',
  seated: { entities: 4, lore: 3, happenings: 4, threads: 1, chapters: 1 },
  tokens_used: 3_965,
  tokens_budgeted: 5_500,
  skipped_for_budget: 2,
  failure_stage: null,
  failure_detail: null,
}

export function readableSummary(over: Partial<CaptureSummary> = {}): CaptureSummaryRead {
  // Parsed, not cast: a stage given without its detail is a mistake in the fixture.
  return { state: 'readable', summary: captureSummarySchema.parse({ ...SUMMARY, ...over }) }
}

/** A light, successful capture of `br_main`'s entry #46, unless told otherwise. */
export function captureRow(over: Partial<CaptureColumns> = {}): CaptureColumns {
  return {
    id: 'pc_default',
    branchId: 'br_main',
    capturedAt: onThe22nd(14, 22, 7),
    captureMode: 'light',
    failureReason: null,
    actionId: 'act_5b7e4c2d-1f3a-4c8e-9b60-7d2e4f6a8c01',
    targetEntryId: 'entry_46',
    storedSize: 97_000,
    summary: readableSummary(),
    ...over,
  }
}

/** One row per card state, each on `br_main` with an id of its own, newest first. */
export const CAPTURE_ROWS: {
  readonly default: CaptureColumns
  readonly deep: CaptureColumns
  readonly failed: CaptureColumns
  readonly timedOut: CaptureColumns
  readonly olderVersion: CaptureColumns
  readonly damagedSummary: CaptureColumns
  readonly noExcerpt: CaptureColumns
  readonly oneOfEach: CaptureColumns
  readonly twoOfEach: CaptureColumns
} = {
  default: captureRow(),
  deep: captureRow({
    id: 'pc_deep',
    capturedAt: onThe22nd(14, 11, 30),
    captureMode: 'deep',
    actionId: 'act_a91c03f7-6d2b-4e15-8a47-0c5b9e7d3f12',
    targetEntryId: 'entry_44',
    storedSize: 5_700_000,
    summary: readableSummary({
      entry_number: 44,
      action_excerpt: 'I ask Kael who else has read the diary.',
      seated: { entities: 3, lore: 2, happenings: 6, threads: 1, chapters: 1 },
      tokens_used: 3_410,
      skipped_for_budget: 1,
    }),
  }),
  failed: captureRow({
    id: 'pc_failed',
    capturedAt: onThe22nd(13, 58, 12),
    failureReason: 'unexpected',
    actionId: 'act_e40d7b86-3c9f-4a21-b5d8-6f1a2c3e4b55',
    targetEntryId: 'entry_42',
    storedSize: 4_000,
    summary: readableSummary({
      entry_number: 42,
      action_excerpt: 'We go down to the crypt before the lamps are lit.',
      seated: seatedEach(0),
      tokens_used: 0,
      tokens_budgeted: 0,
      skipped_for_budget: 0,
      failure_stage: 'knn',
      failure_detail: 'SQLITE_BUSY: database is locked',
    }),
  }),
  timedOut: captureRow({
    id: 'pc_timed_out',
    capturedAt: onThe22nd(13, 41, 9),
    failureReason: 'call',
    actionId: 'act_17c5d2e9-8b4a-4f60-91de-a3b7c8d0e466',
    targetEntryId: 'entry_40',
    storedSize: 4_000,
    summary: readableSummary({
      entry_number: 40,
      action_excerpt: 'Aria counts the steps back up.',
      seated: seatedEach(0),
      tokens_used: 0,
      tokens_budgeted: 0,
      skipped_for_budget: 0,
      failure_stage: 'resolve',
      failure_detail: 'embed timed out after 300000ms',
    }),
  }),
  noExcerpt: captureRow({
    id: 'pc_no_excerpt',
    capturedAt: onThe22nd(13, 20, 41),
    actionId: 'act_6b2f91a4-0e7c-4d38-a6f5-c9d1e2b3a477',
    targetEntryId: 'entry_38',
    storedSize: 88_000,
    summary: readableSummary({ entry_number: 38, action_excerpt: '' }),
  }),
  oneOfEach: captureRow({
    id: 'pc_one_of_each',
    capturedAt: onThe22nd(13, 2, 55),
    actionId: 'act_c83e5a70-4d1b-4796-8f2c-1b0a9d8c7e88',
    targetEntryId: 'entry_36',
    storedSize: 62_000,
    summary: readableSummary({
      entry_number: 36,
      action_excerpt: 'I knock twice and wait.',
      seated: seatedEach(1),
      tokens_used: 1_210,
      skipped_for_budget: 1,
    }),
  }),
  twoOfEach: captureRow({
    id: 'pc_two_of_each',
    capturedAt: onThe22nd(12, 47, 18),
    actionId: 'act_2d9a6c14-7f80-4b53-9e1a-5c4b3a2f1d99',
    targetEntryId: 'entry_34',
    storedSize: 71_000,
    summary: readableSummary({
      entry_number: 34,
      action_excerpt: 'Kael unrolls the harbor chart.',
      seated: seatedEach(2),
      tokens_used: 2_380,
      skipped_for_budget: 0,
    }),
  }),
  olderVersion: captureRow({
    id: 'pc_older_version',
    capturedAt: onThe22nd(12, 31, 26),
    actionId: 'act_f05b8e3d-9a6c-4172-b4e7-8d7c6b5a4faa',
    targetEntryId: 'entry_32',
    storedSize: 91_000,
    summary: { state: 'older-version' },
  }),
  damagedSummary: captureRow({
    id: 'pc_damaged_summary',
    capturedAt: onThe22nd(12, 14, 50),
    actionId: 'act_84a7f1c6-2e5d-4b09-a3c8-9e8d7c6b5abb',
    targetEntryId: 'entry_30',
    storedSize: 93_000,
    summary: { state: 'damaged', reason: 'bad-json' },
  }),
}
