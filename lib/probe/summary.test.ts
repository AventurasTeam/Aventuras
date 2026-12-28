import { describe, expect, it } from 'vitest'

import {
  buildFixtureCapture,
  captureRowOf,
} from '@/components/diagnostics/probe/fixtures/build-capture'
import {
  CAPTURE_VERSION,
  type CaptureCandidate,
  type CaptureCandidateIdentity,
  type CaptureKeywordInjection,
  type DropReason,
  type ProbeCapturePayload,
} from '@/lib/db'
import { buildCaptureSummary, captureSummarySchema, skippedForBudgetOf } from '@/lib/probe'
import type { RetrievalType } from '@/lib/retrieval'

import { captureInput } from './__tests__/fixtures'
import { passFixture } from './__tests__/sim-fixtures'
import { buildCapturePayload } from './payload'

const BASE = buildCapturePayload(captureInput())

const firstLoreRow = (payload: ProbeCapturePayload): CaptureCandidate => {
  const [row] = payload.pools.lore
  if (row === undefined) throw new Error('captureInput() captured no lore row to copy')
  return row
}
const TEMPLATE = firstLoreRow(BASE)

const IDENTITY: Record<RetrievalType, CaptureCandidateIdentity> = {
  entities: { target_kind: 'entity', entity_kind: 'character', status: 'active' },
  lore: { target_kind: 'lore' },
  happenings: { target_kind: 'happening', common_knowledge: false },
  threads: { target_kind: 'thread', status: 'pending' },
  chapters: { target_kind: 'chapter', chapter_number: 1 },
}

const rows = (type: RetrievalType, reasons: readonly DropReason[]): CaptureCandidate[] =>
  reasons.map((drop_reason, i) => ({
    ...TEMPLATE,
    ...IDENTITY[type],
    target_id: `${type}_${i}`,
    selected: drop_reason === 'not_dropped',
    drop_reason,
  }))

// Seats differ by type and from each type's pool sizes, and every type spends tokens and drops a
// row for budget. The entity funnel counts one keyword seat beyond its two ranked ones.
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
  // A seated entity and a cut lore row, neither in a pool here: the cut one counts as skipped.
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

const cut = (
  target_kind: CaptureKeywordInjection['target_kind'],
  target_id: string,
): CaptureKeywordInjection => ({
  target_kind,
  target_id,
  display_name: target_id,
  terms: [target_id],
  tokens_estimated: 900,
  seated: false,
  priority: 5,
})

describe('buildCaptureSummary', () => {
  it('counts seats, tokens and budget drops over the five types', () => {
    expect(buildCaptureSummary(PAYLOAD)).toEqual({
      capture_version: CAPTURE_VERSION,
      entry_number: 14,
      chapter_number: 3,
      action_excerpt: 'I draw the blade and step into the flooded hall.',
      seated: { entities: 3, lore: 1, happenings: 4, threads: 5, chapters: 2 },
      tokens_used: 630,
      tokens_budgeted: 5500,
      // candidate_too_large once, over_budget four times, and the cut keyword row no pool holds;
      // below_threshold and pre_filtered don't.
      skipped_for_budget: 6,
      failure_stage: null,
      failure_detail: null,
    })
  })

  it('counts a cut keyword row the KNN never reached, on a real pass', async () => {
    const { light } = await passFixture('inject')
    const cutRows = light.keyword_injections
      .filter((row) => !row.seated)
      .map((row) => row.target_id)
    const poolIds = [...light.pools.entities, ...light.pools.lore].map((row) => row.target_id)
    const poolDrops = Object.values(light.pools)
      .flat()
      .filter((row) => ['over_budget', 'candidate_too_large'].includes(row.drop_reason))
    expect(cutRows.filter((id) => !poolIds.includes(id))).toEqual(['char_pov'])
    expect(cutRows.filter((id) => poolIds.includes(id))).toEqual(['lo_ledger'])
    expect(poolDrops).toHaveLength(7)

    expect(buildCaptureSummary(light).skipped_for_budget).toBe(8)
  })

  // PAYLOAD's pools drop five rows for budget; each case adds its own keyword rows.
  it.each<[string, number, CaptureKeywordInjection[]]>([
    ['no keyword row', 5, []],
    ['a seated row no pool holds', 5, [{ ...cut('entity', 'en_mira'), seated: true }]],
    ['two cut rows no pool holds', 7, [cut('entity', 'en_mira'), cut('lore', 'lo_accord')]],
    ['a cut row its pool drops as too large', 5, [cut('entity', 'entities_2')]],
    ['a cut row its pool drops over budget', 5, [cut('lore', 'lore_2')]],
    ['a cut row the ranking seated', 5, [cut('lore', 'lore_0')]],
    ['a cut row its pool drops below the threshold', 5, [cut('entity', 'entities_3')]],
    ["a cut entity under a pooled lore row's id", 6, [cut('entity', 'lore_2')]],
    ["a cut lore row under a pooled entity's id", 6, [cut('lore', 'entities_0')]],
  ])('with %s, counts %i', (_label, skipped, keyword_injections) => {
    expect(buildCaptureSummary({ ...PAYLOAD, keyword_injections }).skipped_for_budget).toBe(skipped)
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

describe('buildCaptureSummary under a bad budget', () => {
  const written = (budget: number): ProbeCapturePayload =>
    buildFixtureCapture({
      budgets: { lore: budget },
      rows: {
        entities: [{ id: 'en_near', name: 'Vael', sims: [0.72, 0.68, 0.7] }],
        lore: [{ id: 'lo_near', name: 'The tide ledgers', sims: [0.72, 0.68, 0.7] }],
      },
    })
  const reread = (summary: string) => captureSummarySchema.parse(JSON.parse(summary))

  it.each<[string, number, number, number]>([
    ['NaN', Number.NaN, 27, 3700],
    ['infinite', Number.POSITIVE_INFINITY, 27, 3700],
    ['null', null as unknown as number, 27, 3700],
    ['negative', -5, 27, 3695],
  ])(
    'stores totals its schema accepts, under a lore budget that is %s',
    (_label, budget, tokens_used, tokens_budgeted) => {
      const payload = written(budget)
      const [, , , , , , , stored] = captureRowOf(payload)

      expect(reread(JSON.stringify(buildCaptureSummary(payload)))).toMatchObject({
        tokens_used,
        tokens_budgeted,
      })
      expect(reread(stored as string)).toMatchObject({ tokens_used, tokens_budgeted })
    },
  )
})

describe('buildCaptureSummary over a funnel that lost its figures', () => {
  type Funnel = ProbeCapturePayload['funnels'][RetrievalType]
  const withLore = (figures: Pick<Funnel, 'tokens_used' | 'type_budget'>): ProbeCapturePayload => ({
    ...PAYLOAD,
    funnels: { ...PAYLOAD.funnels, lore: { ...PAYLOAD.funnels.lore, ...figures } },
  })

  it("adds up the other four types' figures", () => {
    expect(buildCaptureSummary(withLore({ tokens_used: null, type_budget: null }))).toMatchObject({
      tokens_used: 585,
      tokens_budgeted: 3700,
    })
  })

  it('reads each figure by itself', () => {
    expect(buildCaptureSummary(withLore({ tokens_used: null, type_budget: 1800 }))).toMatchObject({
      tokens_used: 585,
      tokens_budgeted: 5500,
    })
  })

  // The writer reports a payload it can't sum, so the guard must not pass one over.
  it('still throws on a BigInt', () => {
    const payload = withLore({ tokens_used: 45n as unknown as number, type_budget: 1800 })
    expect(() => buildCaptureSummary(payload)).toThrow(/BigInt/)
  })
})

describe('skippedForBudgetOf', () => {
  // One of the five entity rows was dropped for budget: entities_2, too large.
  it.each<[string, number, { target_id: string; seated: boolean }[]]>([
    ['no keyword match', 1, []],
    ['a seated match no row holds', 1, [{ target_id: 'en_mira', seated: true }]],
    ['a cut match no row holds', 2, [{ target_id: 'en_mira', seated: false }]],
    ['a cut match whose row went for budget', 1, [{ target_id: 'entities_2', seated: false }]],
    ['a cut match whose row was seated', 1, [{ target_id: 'entities_0', seated: false }]],
    ['a cut match whose row fell short', 1, [{ target_id: 'entities_3', seated: false }]],
  ])('with %s, counts %i', (_label, skipped, matches) => {
    expect(skippedForBudgetOf(PAYLOAD.pools.entities, matches)).toBe(skipped)
  })

  it('counts by the results it is handed', () => {
    const rows = PAYLOAD.pools.entities.map(({ target_id }) => ({
      target_id,
      drop_reason: 'over_budget' as const,
    }))
    expect(skippedForBudgetOf(rows, [])).toBe(5)
  })
})

describe('captureSummarySchema', () => {
  const summary = buildCaptureSummary(PAYLOAD)
  const seatTypes = ['entities', 'lore', 'happenings', 'threads', 'chapters'] as const

  it('parses what buildCaptureSummary builds, unchanged', () => {
    expect(captureSummarySchema.parse(JSON.parse(JSON.stringify(summary)))).toEqual(summary)
  })

  it("parses a failed capture's summary, unchanged", () => {
    const failed = { ...summary, failure_stage: 'knn', failure_detail: 'vec0 is gone' }

    expect(captureSummarySchema.parse(failed)).toEqual(failed)
  })

  it.each<[string, Record<string, unknown>]>([
    [
      'an unknown stage',
      { ...summary, failure_stage: 'after_the_pass', failure_detail: 'vec0 is gone' },
    ],
    ['no stage field', { ...summary, failure_stage: undefined }],
    ['no detail field', { ...summary, failure_detail: undefined }],
    ['a numeric detail', { ...summary, failure_stage: 'knn', failure_detail: 500 }],
    ['a stage and no detail', { ...summary, failure_stage: 'knn' }],
    ['a detail and no stage', { ...summary, failure_detail: 'vec0 is gone' }],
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
