import { describe, expect, it } from 'vitest'

import {
  CAPTURE_FAILURE_STAGES,
  type CaptureKeywordInjection,
  type ProbeCapturePayload,
} from '@/lib/db'
import { buildCaptureSummary, simulateCapture } from '@/lib/probe'
import { RETRIEVAL_TYPES, type RetrievalType } from '@/lib/retrieval'

import { funnelOf, matchesOfType, type FunnelFigures } from './funnel'
import { rowsOf } from './score-rows'
import {
  buildFixtureCapture,
  storedCaptureOf,
  type CaptureBuildOptions,
} from '../fixtures/build-capture'
import { CAPTURES } from '../fixtures/captures'
import { SIM_CASES } from '../fixtures/simulate-cases'

const figuresOf = (payload: ProbeCapturePayload, type: RetrievalType): FunnelFigures =>
  funnelOf({ payload, type, rows: rowsOf(payload.pools[type]), funnel: payload.funnels[type] })

const withoutMatch = (payload: ProbeCapturePayload, id: string): ProbeCapturePayload => ({
  ...payload,
  keyword_injections: payload.keyword_injections.filter((match) => match.target_id !== id),
})

type NamedCapture = [name: string, capture: () => ProbeCapturePayload]

const EVERY_CAPTURE: NamedCapture[] = [
  ['light', () => CAPTURES.light()],
  ['deep', () => CAPTURES.deep()],
  ['scored', () => CAPTURES.scored()],
  ['revived', () => CAPTURES.revived()],
  ['revivedPair', () => CAPTURES.revivedPair()],
  ['keyword', () => CAPTURES.keyword()],
  ['firstTurn', () => CAPTURES.firstTurn()],
  ['preFilterTail', () => CAPTURES.preFilterTail()],
  ['fullScale', () => CAPTURES.fullScale()],
  ['zeroBudget', () => CAPTURES.zeroBudget()],
  ['invalidRedundancy', () => CAPTURES.invalidRedundancy()],
  ['invalidCounts', () => CAPTURES.invalidCounts()],
  ['timing', () => CAPTURES.timing(8)],
  ['failedAfterRanking', () => CAPTURES.failedAfterRanking()],
  ...CAPTURE_FAILURE_STAGES.map(
    (stage): NamedCapture => [`failed at ${stage}`, () => CAPTURES.failedAt(stage)],
  ),
]

describe('matchesOfType', () => {
  it("gives entities and lore their own kind's matches, and the other three none", () => {
    const payload = CAPTURES.keyword()
    const idsOf = (type: RetrievalType) =>
      matchesOfType(payload, type).map((match) => match.target_id)
    expect(idsOf('entities')).toEqual(['en_kw_seated', 'en_kw_cut_pooled', 'en_kw_cut_unpooled'])
    expect(idsOf('lore').sort()).toEqual(['lo_kw_cut_unpooled', 'lo_kw_seated'])
    for (const type of ['happenings', 'threads', 'chapters'] as const) {
      expect(idsOf(type)).toEqual([])
    }
  })
})

describe('funnelOf, rows skipped for budget', () => {
  it.each(EVERY_CAPTURE)("adds up to the summary's count over %s", (_name, capture) => {
    const payload = capture()
    const skipped = RETRIEVAL_TYPES.map((type) => figuresOf(payload, type).skipped)
    expect(skipped.reduce((total, count) => total + count, 0)).toBe(
      buildCaptureSummary(payload).skipped_for_budget,
    )
  })

  it('counts a cut keyword match no pool holds once, in its own type', () => {
    const payload = CAPTURES.keyword()
    const skippedWithout = (id: string, type: RetrievalType) =>
      figuresOf(payload, type).skipped - figuresOf(withoutMatch(payload, id), type).skipped
    expect(skippedWithout('en_kw_cut_unpooled', 'entities')).toBe(1)
    expect(skippedWithout('en_kw_cut_unpooled', 'lore')).toBe(0)
    expect(skippedWithout('lo_kw_cut_unpooled', 'lore')).toBe(1)
    expect(skippedWithout('lo_kw_cut_unpooled', 'entities')).toBe(0)
  })

  it('counts a cut match its pool holds by the pool result alone', () => {
    const payload = CAPTURES.keyword()
    const pooled = payload.pools.entities.filter((row) => row.target_id === 'en_kw_cut_pooled')
    expect(pooled.map((row) => row.drop_reason)).toEqual(['over_budget'])
    const matchAlone: ProbeCapturePayload = {
      ...payload,
      keyword_injections: payload.keyword_injections.filter(
        (match) => match.target_id === 'en_kw_cut_pooled',
      ),
    }
    const { skipped } = funnelOf({
      payload: matchAlone,
      type: 'entities',
      rows: rowsOf(pooled),
      funnel: payload.funnels.entities,
    })
    expect(skipped).toBe(1)
  })

  it("never counts an entity match toward lore, even under a lore row's id", () => {
    const scored = CAPTURES.scored()
    const match: CaptureKeywordInjection = {
      target_kind: 'entity',
      target_id: 'lo_plain',
      display_name: 'Not the lore row',
      terms: ['vow'],
      tokens_estimated: 40,
      seated: false,
      priority: 1,
    }
    const payload: ProbeCapturePayload = { ...scored, keyword_injections: [match] }
    expect(matchesOfType(payload, 'lore')).toEqual([])
    expect(figuresOf(payload, 'lore').skipped).toBe(figuresOf(scored, 'lore').skipped)
    expect(figuresOf(payload, 'entities').skipped).toBe(figuresOf(scored, 'entities').skipped + 1)
  })
})

describe('funnelOf, the other figures', () => {
  it("takes pool, kept, seated, tokens and budget from the capture's funnel, unclamped", () => {
    const funnel = {
      pool_size: 1248,
      pre_filtered_size: 200,
      selected_count: 4,
      tokens_used: 17,
      type_budget: 1,
    }
    const payload: ProbeCapturePayload = {
      ...CAPTURES.scored(),
      stale_counts: { entities: 1, lore: 2, happenings: 3, threads: 4, chapters: 5 },
    }
    expect(funnelOf({ payload, type: 'happenings', rows: [], funnel })).toEqual({
      pool: 1248,
      kept: 200,
      aboveThreshold: 103,
      seated: 4,
      byKeyword: 0,
      tokensUsed: 17,
      budget: 1,
      skipped: 64,
      stale: 3,
    })
  })

  it('counts a revived row above the threshold, one that then went over budget included', () => {
    // hp_fresh, hp_mild, hp_floor, hp_exempt and hp_oldvow; not hp_low or hp_after.
    const payload = CAPTURES.revived()
    const oldVow = payload.pools.happenings.find((row) => row.target_id === 'hp_oldvow')
    expect(oldVow?.drop_reason).toBe('over_budget')
    expect(figuresOf(payload, 'happenings').aboveThreshold).toBe(5)
  })

  it('never counts a row cut before ranking above the threshold', () => {
    const payload = CAPTURES.preFilterTail()
    const cut = payload.pools.happenings.filter((row) => row.drop_reason === 'pre_filtered')
    expect(cut).toHaveLength(30)
    const figures = funnelOf({
      payload,
      type: 'happenings',
      rows: rowsOf(cut),
      funnel: payload.funnels.happenings,
    })
    expect(figures.aboveThreshold).toBe(0)
  })

  it("reads a row's edited rank and result, not its captured ones", () => {
    const payload = CAPTURES.revived()
    const { happenings } = simulateCapture(payload, {
      ranker: { minScoreThreshold: 0 },
    }).types
    if (happenings.status === 'refused') throw new Error('The edit refused happenings')
    const { rows, funnel } = happenings
    // All seven ranked rows clear a minimum of 0; two of them fell short as captured.
    expect(funnelOf({ payload, type: 'happenings', rows, funnel }).aboveThreshold).toBe(7)

    const unranked = rows.map((row) => ({
      ...row,
      simulated: { ...row.simulated, mmr_rank: null, drop_reason: 'pre_filtered' as const },
    }))
    expect(funnelOf({ payload, type: 'happenings', rows: unranked, funnel }).aboveThreshold).toBe(0)
  })

  it('counts a row the edit lifts under the minimum in no figure but the kept', () => {
    const { payload, edit } = SIM_CASES.liftedUnderTheMinimum
    const { happenings } = simulateCapture(payload(), edit).types
    if (happenings.status === 'refused') throw new Error('The edit refused happenings')
    const { rows, funnel } = happenings
    const figures = funnelOf({ payload: payload(), type: 'happenings', rows, funnel })
    expect(figures).toEqual(figuresOf(payload(), 'happenings'))
    expect(figures).toMatchObject({
      pool: 230,
      kept: 200,
      aboveThreshold: 103,
      seated: 39,
      tokensUsed: 1494,
      skipped: 64,
    })
  })

  it('says how many of the seated came by keyword', () => {
    const payload = CAPTURES.keyword()
    expect(figuresOf(payload, 'entities')).toMatchObject({ seated: 5, byKeyword: 1 })
    expect(figuresOf(payload, 'lore').byKeyword).toBe(1)
  })

  it("counts a simulated row by the edit's result", () => {
    const payload = CAPTURES.revived()
    const { happenings } = simulateCapture(payload, {
      budgets: { happenings: 1 },
    }).types
    if (happenings.status === 'refused') throw new Error('The edit refused happenings')
    const { rows, funnel } = happenings
    expect(funnelOf({ payload, type: 'happenings', rows, funnel })).toEqual({
      pool: 7,
      kept: 7,
      aboveThreshold: 5,
      seated: 0,
      byKeyword: 0,
      tokensUsed: 0,
      budget: 1,
      skipped: 5,
      stale: 0,
    })
  })
})

describe('funnelOf, under a bad budget', () => {
  // As a reader gets one: packed and decoded, which is where NaN turns into null.
  const stored = (options: CaptureBuildOptions): ProbeCapturePayload =>
    storedCaptureOf(buildFixtureCapture(options)).payload
  const spentAndBudget = (payload: ProbeCapturePayload, type: RetrievalType) => {
    const { tokensUsed, budget } = figuresOf(payload, type)
    return { tokensUsed, budget }
  }

  it.each<[string, number, { tokensUsed: number | null; budget: number | null }]>([
    ['NaN', Number.NaN, { tokensUsed: null, budget: null }],
    ['-5', -5, { tokensUsed: 0, budget: -5 }],
  ])("reads a budget of %s off that type's funnel alone", (_label, lore, figures) => {
    const payload = stored({ budgets: { lore } })
    expect(spentAndBudget(payload, 'lore')).toEqual(figures)
    expect(spentAndBudget(payload, 'entities')).toEqual({ tokensUsed: 0, budget: 1200 })
  })

  it('reads each of the two figures by itself', () => {
    const withFigures = (tokens_used: number, type_budget: number) =>
      stored({
        budgets: { lore: Number.NaN },
        patch: (payload) => ({
          ...payload,
          funnels: {
            ...payload.funnels,
            lore: { ...payload.funnels.lore, tokens_used, type_budget },
          },
        }),
      })
    expect(spentAndBudget(withFigures(705, Number.NaN), 'lore')).toEqual({
      tokensUsed: 705,
      budget: null,
    })
    expect(spentAndBudget(withFigures(Number.NaN, 1500), 'lore')).toEqual({
      tokensUsed: null,
      budget: 1500,
    })
  })

  it('reads a figure still NaN, on a payload never packed, as missing', () => {
    const payload = buildFixtureCapture({ budgets: { lore: Number.NaN } })
    expect(spentAndBudget(payload, 'lore')).toEqual({ tokensUsed: null, budget: null })
  })
})
