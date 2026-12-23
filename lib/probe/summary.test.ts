import { describe, expect, it } from 'vitest'

import type { CaptureCandidate, DropReason, ProbeCapturePayload } from '@/lib/db'
import { buildCaptureSummary, captureSummarySchema } from '@/lib/probe'
import type { RetrievalType } from '@/lib/retrieval'

import { captureInput } from './__tests__/fixtures'
import { buildCapturePayload } from './payload'

const BASE = buildCapturePayload(captureInput())

const firstLoreRow = (payload: ProbeCapturePayload): CaptureCandidate => {
  const [row] = payload.pools.lore
  if (row === undefined) throw new Error('captureInput() captured no lore row to copy')
  return row
}
const TEMPLATE = firstLoreRow(BASE)

const KIND = {
  entities: 'entity',
  lore: 'lore',
  happenings: 'happening',
  threads: 'thread',
  chapters: 'chapter',
} as const satisfies Record<RetrievalType, CaptureCandidate['target_kind']>

const rows = (type: RetrievalType, reasons: readonly DropReason[]): CaptureCandidate[] =>
  reasons.map((drop_reason, i) => ({
    ...TEMPLATE,
    target_kind: KIND[type],
    target_id: `${type}_${i}`,
    selected: drop_reason === 'not_dropped',
    drop_reason,
  }))

// No two numbers a summary could confuse are equal: seats differ between types and from each type's
// pool sizes, and every type spends tokens and drops a row for budget. Entities seat one keyword
// row beyond their two ranked seats, as a funnel counts them.
const PAYLOAD: ProbeCapturePayload = {
  ...BASE,
  entry_number: 14,
  chapter_number: 3,
  action_excerpt: 'I draw the blade and step into the flooded hall.',
  funnels: {
    entities: {
      pool_size: 5,
      pre_filtered_size: 4,
      selected_count: 3,
      tokens_used: 110,
      type_budget: 1200,
    },
    lore: {
      pool_size: 3,
      pre_filtered_size: 3,
      selected_count: 1,
      tokens_used: 45,
      type_budget: 1800,
    },
    happenings: {
      pool_size: 6,
      pre_filtered_size: 5,
      selected_count: 4,
      tokens_used: 310,
      type_budget: 1500,
    },
    threads: {
      pool_size: 7,
      pre_filtered_size: 6,
      selected_count: 5,
      tokens_used: 70,
      type_budget: 400,
    },
    chapters: {
      pool_size: 3,
      pre_filtered_size: 3,
      selected_count: 2,
      tokens_used: 95,
      type_budget: 600,
    },
  },
  pools: {
    entities: rows('entities', [
      'not_dropped',
      'not_dropped',
      'candidate_too_large',
      'below_threshold',
      'pre_filtered',
    ]),
    lore: rows('lore', ['not_dropped', 'below_threshold', 'over_budget']),
    happenings: rows('happenings', [
      'not_dropped',
      'not_dropped',
      'not_dropped',
      'not_dropped',
      'over_budget',
      'pre_filtered',
    ]),
    threads: rows('threads', [
      'not_dropped',
      'not_dropped',
      'not_dropped',
      'not_dropped',
      'not_dropped',
      'over_budget',
      'pre_filtered',
    ]),
    chapters: rows('chapters', ['not_dropped', 'not_dropped', 'over_budget']),
  },
  // A seated entity and a cut lore row, neither in a pool here: only pool rows count as skipped.
  keyword_injections: [
    {
      target_kind: 'entity',
      target_id: 'en_mira',
      display_name: 'Mira',
      terms: ['mira'],
      tokens_estimated: 30,
      seated: true,
      priority: 10,
    },
    {
      target_kind: 'lore',
      target_id: 'lo_accord',
      display_name: 'The Flood Accord',
      terms: ['accord'],
      tokens_estimated: 900,
      seated: false,
      priority: 5,
    },
  ],
}

describe('buildCaptureSummary', () => {
  it('counts seats, tokens and budget drops over the five types', () => {
    expect(buildCaptureSummary(PAYLOAD)).toEqual({
      capture_version: 8,
      entry_number: 14,
      chapter_number: 3,
      action_excerpt: 'I draw the blade and step into the flooded hall.',
      seated: { entities: 3, lore: 1, happenings: 4, threads: 5, chapters: 2 },
      tokens_used: 630,
      tokens_budgeted: 5500,
      // candidate_too_large once, over_budget four times; below_threshold and pre_filtered don't count.
      skipped_for_budget: 5,
      failure_stage: null,
      failure_detail: null,
    })
  })

  it("names the payload's own version", () => {
    expect(buildCaptureSummary({ ...PAYLOAD, capture_version: 41 }).capture_version).toBe(41)
  })

  it("carries a failed capture's stage and detail", () => {
    const failed: ProbeCapturePayload = {
      ...PAYLOAD,
      failure_reason: 'call',
      failure_stage: 'knn',
      failure_detail: 'vec0 table entities_vec_384 is missing',
    }

    expect(buildCaptureSummary(failed)).toMatchObject({
      failure_stage: 'knn',
      failure_detail: 'vec0 table entities_vec_384 is missing',
    })
  })
})

describe('captureSummarySchema', () => {
  const summary = buildCaptureSummary(PAYLOAD)
  const seatTypes = ['entities', 'lore', 'happenings', 'threads', 'chapters'] as const

  it('parses what buildCaptureSummary builds, unchanged', () => {
    expect(captureSummarySchema.parse(JSON.parse(JSON.stringify(summary)))).toEqual(summary)
  })

  it.each<[string, Record<string, unknown>]>([
    ['an unknown stage', { ...summary, failure_stage: 'after_the_pass' }],
    ['no stage field', { ...summary, failure_stage: undefined }],
    ['no detail field', { ...summary, failure_detail: undefined }],
    ['a numeric detail', { ...summary, failure_detail: 500 }],
    ['a fractional capture version', { ...summary, capture_version: 8.5 }],
    ['a fractional entry number', { ...summary, entry_number: 14.5 }],
    ['a fractional chapter number', { ...summary, chapter_number: 3.5 }],
    ['textual tokens used', { ...summary, tokens_used: '630' }],
    ['textual tokens budgeted', { ...summary, tokens_budgeted: '5500' }],
    ['a fractional skipped count', { ...summary, skipped_for_budget: 1.5 }],
    ['a negative skipped count', { ...summary, skipped_for_budget: -1 }],
    ['no excerpt', { ...summary, action_excerpt: undefined }],
  ])('refuses a summary with %s', (_label, candidate) => {
    expect(captureSummarySchema.safeParse(candidate).success).toBe(false)
  })

  it.each(seatTypes.flatMap((type) => [1.5, -1].map((count) => [type, count] as const)))(
    'refuses seats for %s counted as %d',
    (type, count) => {
      const candidate = { ...summary, seated: { ...summary.seated, [type]: count } }

      expect(captureSummarySchema.safeParse(candidate).success).toBe(false)
    },
  )
})
