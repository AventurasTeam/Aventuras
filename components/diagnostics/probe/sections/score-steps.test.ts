import { describe, expect, it } from 'vitest'

import type { ProbeCapturePayload } from '@/lib/db'
import { mergeRankerParams, simulateCapture, type SimulationEdit } from '@/lib/probe'
import {
  allFixtures,
  chapterlessFixture,
  chapterOrderFixture,
  chapterTailFixture,
  latchFixture,
} from '@/lib/probe/__tests__/sim-fixtures'
import { RETRIEVAL_TYPES, type RankerParams, type RetrievalType } from '@/lib/retrieval'

import { revivedSet, rowsOf, shown, type ScoreRow } from './score-rows'
import { explainScore, type ScoreExplanation, type ScoreStep } from './score-steps'
import { buildFixtureCapture } from '../fixtures/build-capture'
import { CAPTURES } from '../fixtures/captures'
import { SIM_CASES } from '../fixtures/simulate-cases'

type StepKind = ScoreStep['kind']
type Explained = { row: ScoreRow; why: ScoreExplanation }

// Every fixture whose pass didn't fail.
const BUILT: readonly (readonly [name: string, build: () => ProbeCapturePayload])[] = [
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
]

const SIMULATED = [
  ...(await allFixtures()),
  await chapterlessFixture(),
  await chapterOrderFixture(),
  await chapterTailFixture(),
].flatMap(({ name, light, deep }) => [
  [`${name}, light`, light] as const,
  [`${name}, deep`, deep] as const,
])

const DEEP = [
  ['the deep capture', CAPTURES.deep()] as const,
  ...SIMULATED.filter(([, payload]) => payload.capture_mode === 'deep'),
]

const EDIT = {
  weights: { action: 0.9, digest: 0.05, summary: 0.4, direct: 0.1 },
  lambda: { entities: 0.3, happenings: 0.2, threads: 0.1 },
  pinBoost: { lore: 1 },
  kwBoost: 0.4,
  tauRevive: 0.2,
  chapterBoost: 2,
  lambdaDiv: 0.5,
  minScoreThreshold: 0.3,
}

const CAN_ACT: Record<RetrievalType, readonly StepKind[]> = {
  entities: ['blend', 'decay', 'keyword', 'revivalFloor'],
  lore: ['blend', 'pin', 'keyword', 'revivalFloor'],
  happenings: ['blend', 'decay', 'keyword', 'revivalFloor', 'chapterBoost'],
  threads: ['blend', 'decay', 'revivalFloor'],
  chapters: ['blend', 'keyword', 'revivalFloor'],
}

function explainAll(rows: readonly ScoreRow[], ranker: RankerParams): Explained[] {
  const revived = revivedSet(rows, ranker.minScoreThreshold)
  return rows.map((row) => ({ row, why: explainScore(row, ranker, revived.has(row)) }))
}

const explainPool = (payload: ProbeCapturePayload, type: RetrievalType): Explained[] =>
  explainAll(rowsOf(payload.pools[type]), payload.params.ranker)

function explained(payload: ProbeCapturePayload, type: RetrievalType, id: string): Explained {
  const found = explainPool(payload, type).find(({ row }) => row.captured.target_id === id)
  if (found === undefined) throw new Error(`the fixture holds no ${type} row ${id}`)
  return found
}

const kindsOf = (why: ScoreExplanation): StepKind[] => why.steps.map((step) => step.kind)

function stepOf<K extends StepKind>(
  why: ScoreExplanation,
  kind: K,
): Extract<ScoreStep, { kind: K }> {
  const step = why.steps.find((s): s is Extract<ScoreStep, { kind: K }> => s.kind === kind)
  if (step === undefined) throw new Error(`no ${kind} step among ${kindsOf(why).join(', ')}`)
  return step
}

/** The rows whose worked score isn't the captured one to the last bit. */
const misses = (payload: ProbeCapturePayload): string[] =>
  RETRIEVAL_TYPES.flatMap((type) =>
    explainPool(payload, type).flatMap(({ row, why }) => {
      const { target_id, final_score } = row.captured
      const last = why.steps.at(-1)?.running
      return Object.is(why.finalScore, final_score) && Object.is(last, final_score)
        ? []
        : [`${type} ${target_id}: worked ${last}, captured ${final_score}`]
    }),
  )

const rowCount = (payload: ProbeCapturePayload): number =>
  RETRIEVAL_TYPES.reduce((sum, type) => sum + payload.pools[type].length, 0)

describe('the worked score', () => {
  it.each(BUILT)(
    'ends on the captured one on every row of %s',
    (name, build) => {
      const payload = build()
      expect(misses(payload)).toEqual([])
      expect(rowCount(payload) > 0).toBe(name !== 'firstTurn')
    },
    30_000,
  )

  it.each(SIMULATED)(
    "ends on the captured one on every row of the simulator's %s",
    (_, payload) => {
      expect(misses(payload)).toEqual([])
      expect(rowCount(payload)).toBeGreaterThan(0)
    },
  )

  it('shows no step its type has no channel for', () => {
    for (const [name, build] of BUILT) {
      const payload = build()
      for (const type of RETRIEVAL_TYPES) {
        const kinds = new Set(explainPool(payload, type).flatMap(({ why }) => kindsOf(why)))
        const foreign = [...kinds].filter((kind) => !CAN_ACT[type].includes(kind))
        expect(foreign, `${name} ${type}`).toEqual([])
      }
    }
  }, 30_000)
})

describe('the steps that acted', () => {
  it('shows the decay and the chapter boost of a happening in a seated chapter', () => {
    const { why } = explained(CAPTURES.scored(), 'happenings', 'hp_boosted')
    expect(kindsOf(why)).toEqual(['blend', 'decay', 'chapterBoost'])
    expect(stepOf(why, 'chapterBoost').factor).toBe(1.3)
  })

  it('shows a keyword match as what it added', () => {
    const { why } = explained(CAPTURES.scored(), 'happenings', 'hp_kw')
    expect(stepOf(why, 'keyword').boost).toBe(0.1)
  })

  it('shows a lore priority as a pin, and no decay', () => {
    const { why } = explained(CAPTURES.scored(), 'lore', 'lo_p29')
    expect(kindsOf(why)).toEqual(['blend', 'pin'])
    expect(stepOf(why, 'pin').pinSignal).toBe(0.29)
    expect(stepOf(why, 'pin').factor).toBeCloseTo(1.0725, 10)
  })

  it('pins a lore row before adding its keyword match, as the ranker does', () => {
    const payload = buildFixtureCapture({
      rows: {
        lore: [
          { id: 'lo_both', name: 'Both', sims: [0.5, 0.5, 0.5], pinSignal: 0.6, keywordHit: true },
        ],
      },
    })
    const { row, why } = explained(payload, 'lore', 'lo_both')
    expect(kindsOf(why)).toEqual(['blend', 'pin', 'keyword'])
    expect(why.finalScore).toBe(row.captured.final_score)
  })

  it("says a happening's pin on its decay, with its age", () => {
    const { why } = explained(CAPTURES.scored(), 'happenings', 'hp_pinned')
    expect(kindsOf(why)).not.toContain('pin')
    const decay = stepOf(why, 'decay')
    expect(decay.pinSignal).toBe(0.5)
    expect(decay.chaptersOld).toBe(6)
    expect(decay.factor).toBeCloseTo(0.8105842, 7)
  })

  it('shows neither decay nor pin on common knowledge, and marks it', () => {
    const { why } = explained(CAPTURES.scored(), 'happenings', 'hp_common')
    expect(kindsOf(why)).not.toContain('decay')
    expect(kindsOf(why)).not.toContain('pin')
    expect(why.commonKnowledge).toBe(true)
    expect(explained(CAPTURES.scored(), 'happenings', 'hp_seated').why.commonKnowledge).toBe(false)
  })
})

// Three facts, apart: the flag (`bypass_triggered`), the score floor, which needs the flag, and the
// exemption from the threshold, which needs the flag and a row under the minimum at or before it.
describe('what the bypass did', () => {
  it('shows the floor where it raised the score, beside the exemption', () => {
    const { row, why } = explained(CAPTURES.revived(), 'happenings', 'hp_floor')
    const step = stepOf(why, 'revivalFloor')
    expect(step.running).toBe(step.floor)
    expect(step.floor).toBe(row.captured.sim_blend - 0.85)
    expect(step.tauRevive).toBe(0.85)
    expect(why.exempted).toEqual({ tauRevive: 0.85 })
  })

  it('exempts a row whose floor did nothing, and shows no floor', () => {
    const { row, why } = explained(CAPTURES.revived(), 'happenings', 'hp_exempt')
    expect(row.captured.bypass_triggered).toBe(true)
    expect(kindsOf(why)).not.toContain('revivalFloor')
    expect(why.exempted).toEqual({ tauRevive: 0.85 })
  })

  it('exempts no fresh row the threshold never reached', () => {
    const { row, why } = explained(CAPTURES.revived(), 'happenings', 'hp_fresh')
    expect(row.captured.bypass_triggered).toBe(true)
    expect(kindsOf(why)).not.toContain('revivalFloor')
    expect(why.exempted).toBeNull()
  })

  it('keeps the exemption of a row the budget then dropped', () => {
    const { why } = explained(CAPTURES.revived(), 'happenings', 'hp_oldvow')
    expect(why.result).toBe('over_budget')
    expect(why.exempted).toEqual({ tauRevive: 0.85 })
  })
})

describe('after the score', () => {
  it('scales a lone row and takes no penalty from it', () => {
    const payload = buildFixtureCapture({
      queries: { digest: false, summary: false, emitted: [] },
      rows: { happenings: [{ id: 'hp_lone', name: 'A lone row', sims: [0.18, null, null] }] },
    })
    const { why } = explained(payload, 'happenings', 'hp_lone')
    expect(why.finalScore).toBeCloseTo(0.18, 10)
    expect(why.diversity).toEqual({
      scale: 0.75,
      scaled: expect.closeTo(0.135, 10),
      penalty: 0,
      after: expect.closeTo(0.135, 10),
      minimum: 0.15,
      rank: 1,
    })
    expect(why.result).toBe('below_threshold')
  })

  it('gives a row unlike the ones before it a negative penalty', () => {
    const { why } = explained(CAPTURES.revivedPair(), 'happenings', 'hp_old')
    expect(why.diversity?.penalty).toBeLessThan(0)
    expect(why.diversity?.rank).toBe(2)
  })

  // Blends of 0.195 and 0.19 at a cosine of -0.05: 0.146 falls under the minimum, 0.155 doesn't.
  it('says a row over the minimum ranked behind one that fell under it', () => {
    const payload = buildFixtureCapture({
      queries: { digest: false, summary: false, emitted: [] },
      rows: {
        happenings: [
          {
            id: 'hp_under',
            name: 'Under it',
            sims: [0.195, null, null],
            vector: [1, 0, 0, 0, 0, 0, 0, 0],
          },
          {
            id: 'hp_behind',
            name: 'Behind it',
            sims: [0.19, null, null],
            vector: [-0.05, Math.sqrt(1 - 0.05 ** 2), 0, 0, 0, 0, 0, 0],
          },
        ],
      },
    })
    const under = explained(payload, 'happenings', 'hp_under').why
    expect(under.diversity?.after).toBeCloseTo(0.14625, 6)
    expect(under).toMatchObject({ result: 'below_threshold', behindOneUnder: false })
    const { row, why: behind } = explained(payload, 'happenings', 'hp_behind')
    expect(behind.diversity?.after).toBeCloseTo(0.155, 6)
    expect(behind).toMatchObject({
      result: 'below_threshold',
      exempted: null,
      behindOneUnder: true,
    })
    // On the minimum isn't under it.
    const { ranker } = payload.params
    const onIt = { ...ranker, minScoreThreshold: row.captured.mmr_score! }
    expect(explainScore(row, onIt, false).behindOneUnder).toBe(true)
  })

  it('says it of no row the threshold let through, nor of one cut before ranking', () => {
    const { why: seated } = explained(CAPTURES.scored(), 'happenings', 'hp_seated')
    expect(seated.behindOneUnder).toBe(false)
    const { why: exempt } = explained(CAPTURES.revived(), 'happenings', 'hp_exempt')
    expect(exempt.behindOneUnder).toBe(false)
    const { why: cut } = explained(CAPTURES.preFilterTail(), 'happenings', 'hp_cutflag')
    expect(cut.behindOneUnder).toBe(false)
  })

  it('gives a cut row no rank and no diversity step, and a deep one its price', () => {
    const { row, why } = explained(CAPTURES.preFilterTail(), 'happenings', 'hp_cutflag')
    expect(row.captured.bypass_triggered).toBe(true)
    expect(why).toMatchObject({
      result: 'pre_filtered',
      diversity: null,
      exempted: null,
      priced: {
        text: 'The oldest vow\nThe oldest vow comes up again in the harbour town.\nKnown to: Kael',
        tokens: 25,
      },
    })
  })

  it('gives a cut row of a light capture no price', () => {
    const light = buildFixtureCapture({
      pools: { happenings: 229 },
      rows: {
        happenings: [
          { id: 'hp_cutflag', name: 'The oldest vow', sims: [0.92, 0.9, 0.88], chaptersOld: 40 },
        ],
      },
    })
    const { why } = explained(light, 'happenings', 'hp_cutflag')
    expect(why).toMatchObject({ result: 'pre_filtered', priced: null })
  })

  it("prices a ranked row with the capture's text and cost", () => {
    const { row, why } = explained(CAPTURES.scored(), 'happenings', 'hp_seated')
    expect(why.result).toBe('not_dropped')
    expect(why.priced).toEqual({
      text: row.captured.display_text,
      tokens: row.captured.tokens_estimated,
    })
    expect(why.priced?.text.length).toBeGreaterThan(0)
    expect(why.priced?.tokens).toBeGreaterThan(0)
  })
})

describe('a simulated row', () => {
  it("works a simulated row under the edit's parameters", () => {
    const payload = buildFixtureCapture({
      mode: 'deep',
      queries: { digest: true, summary: true, emitted: [] },
      rows: {
        chapters: [{ id: 'ch_flood', name: 'The flood', sims: [0.8, 0.8, 0.8], chapterNumber: 1 }],
        happenings: [
          {
            id: 'hp_gate',
            name: 'The lower gate gave way',
            sims: [0.6, 0.6, 0.6],
            chaptersOld: 2,
            occurredInChapter: 'ch_flood',
          },
        ],
      },
    })
    const { happenings } = simulateCapture(payload, { ranker: { chapterBoost: 2 } }).types
    if (happenings.status !== 'simulated') throw new Error(`refused: ${happenings.reason}`)
    const edited: RankerParams = { ...payload.params.ranker, chapterBoost: 2 }
    const { row, why } = explainAll(happenings.rows, edited)[0]
    expect(stepOf(why, 'chapterBoost').factor).toBe(2)
    expect(why.finalScore).toBe(shown(row).final_score)
    // The edit moved the score, so the line above isn't the captured one.
    expect(why.finalScore).toBeGreaterThan(row.captured.final_score)
  })

  it('is worked from its simulated values, not one captured value among them', () => {
    const { row, why: captured } = explained(CAPTURES.scored(), 'happenings', 'hp_kw')
    expect(row.captured).toMatchObject({ bypass_triggered: false, drop_reason: 'not_dropped' })
    expect(kindsOf(captured)).toEqual(['blend', 'decay', 'keyword'])

    const simulated: ScoreRow = {
      captured: row.captured,
      simulated: {
        sim_blend: 0.75,
        recency_factor: 0.5,
        kw_boost_value: 0.125,
        bypass_triggered: true,
        final_score: 0.625,
        mmr_score: 0.25,
        mmr_rank: 6,
        selected: false,
        drop_reason: 'over_budget',
      },
      selectionFlip: 'dropped',
      scoreMoved: true,
      dropReasonChanged: true,
      bypassChanged: true,
    }
    const edited: RankerParams = {
      ...CAPTURES.scored().params.ranker,
      tauRevive: 0.125,
      lambdaDiv: 0.5,
      minScoreThreshold: 0.375,
    }
    // Binary fractions, so every figure below is exact.
    expect(explainScore(simulated, edited, true)).toMatchObject({
      steps: [
        { kind: 'blend', running: 0.75 },
        { kind: 'decay', factor: 0.5, chaptersOld: 1, pinSignal: 0, running: 0.375 },
        { kind: 'keyword', boost: 0.125, running: 0.5 },
        { kind: 'revivalFloor', floor: 0.625, tauRevive: 0.125, running: 0.625 },
      ],
      finalScore: 0.625,
      diversity: {
        scale: 0.5,
        scaled: 0.3125,
        penalty: 0.0625,
        after: 0.25,
        minimum: 0.375,
        rank: 7,
      },
      result: 'over_budget',
      exempted: { tauRevive: 0.125 },
    })
  })

  /** What the Sheet is told of one row under an edit. */
  const underEdit = (payload: ProbeCapturePayload, over: SimulationEdit['ranker'], id: string) => {
    const { happenings } = simulateCapture(payload, { ranker: over }).types
    if (happenings.status !== 'simulated') throw new Error(`refused: ${happenings.reason}`)
    const edited = mergeRankerParams(payload.params.ranker, over)
    const found = explainAll(happenings.rows, edited).find(
      ({ row }) => row.captured.target_id === id,
    )
    if (found === undefined) throw new Error(`no row ${id}`)
    return found
  }

  it('works the score, diversity and rank of a row the edit ranks, priced as captured', () => {
    const { payload, edit } = SIM_CASES.liftedUnderTheMinimum
    const { row, why } = underEdit(payload(), edit.ranker, 'hp_tail')
    expect(kindsOf(why)).toEqual(['blend', 'keyword'])
    expect(why.finalScore).toBe(shown(row).final_score)
    expect(why).toMatchObject({
      finalScore: 0.3,
      diversity: { minimum: 0.15, rank: 162 },
      result: 'below_threshold',
      behindOneUnder: false,
      priced: {
        text: 'The oldest vow\nThe oldest vow comes up again in the harbour town.\nKnown to: Kael',
        tokens: 25,
      },
    })
  })

  it('says a lifted row over the minimum ranked behind one that fell under it', async () => {
    const { deep } = await latchFixture()
    const { why } = underEdit(deep, { kwBoost: 0.12 }, 'hap_behind')
    expect(why).toMatchObject({
      result: 'below_threshold',
      diversity: { rank: 2 },
      behindOneUnder: true,
      exempted: null,
      priced: { text: 'The guild wrote it down and nobody asked again.', tokens: 15 },
    })
  })

  it("gives a row the edit cuts no diversity step, and keeps the capture's price", () => {
    const { payload, edit } = SIM_CASES.liftedUnderTheMinimum
    const { row, why } = underEdit(payload(), edit.ranker, 'hp_gen_160')
    expect(why).toMatchObject({ diversity: null, result: 'pre_filtered', behindOneUnder: false })
    expect(why.priced).toEqual({ text: row.captured.display_text, tokens: 41 })
  })

  it.each(DEEP)(
    'ends on the simulated score on every row of %s, every knob edited',
    (_, payload) => {
      const { types } = simulateCapture(payload, { ranker: EDIT })
      const { ranker } = payload.params
      const edited: RankerParams = {
        ...ranker,
        ...EDIT,
        lambda: { ...ranker.lambda, ...EDIT.lambda },
        pinBoost: { ...ranker.pinBoost, ...EDIT.pinBoost },
      }
      let moved = 0
      for (const type of RETRIEVAL_TYPES) {
        const result = types[type]
        if (result.status !== 'simulated') continue
        for (const { row, why } of explainAll(result.rows, edited)) {
          expect(why.finalScore, `${type} ${row.captured.target_id}`).toBe(shown(row).final_score)
          if (why.finalScore !== row.captured.final_score) moved++
        }
      }
      expect(moved).toBeGreaterThan(0)
    },
  )
})
