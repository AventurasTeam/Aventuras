import { describe, expect, it } from 'vitest'

import type { CaptureCandidate, DropReason, ProbeCapturePayload } from '@/lib/db'
import { simulateCapture, type SimulatedValues, type SimulationEdit } from '@/lib/probe'
import {
  RANKER_DEFAULTS,
  RETRIEVAL_TYPES,
  type QuerySource,
  type RetrievalType,
} from '@/lib/retrieval'

import {
  columnSpecs,
  liveQueries,
  mutedRow,
  resultLabel,
  rowLabelOf,
  toneOfChange,
  type CellTone,
  type ColumnContext,
} from './score-columns'
import { revivedSet, rowsOf, type ScoreRow } from './score-rows'
import { CAPTURES } from '../fixtures/captures'
import { SIM_CASES } from '../fixtures/simulate-cases'
import { outcomeOf } from '../simulate/outcome'
import { rowChanges, type RowChange } from '../simulate/row-change'

type Queries = ProbeCapturePayload['queries']
/** The fields every kind of row has. */
type RowFields = Partial<Omit<CaptureCandidate, 'target_kind'>>

const query = (source: QuerySource, text: string): Queries[number] => ({
  text,
  token_count: text === '' ? 0 : 5,
  source,
  redundancy: null,
  redundancy_k: null,
})

const stack = (digest: string, summary: string, emitted: number): Queries => [
  query('user_action', 'We go down to the crypt.'),
  query('structural_digest', digest),
  query('piggyback_summary', summary),
  ...Array.from({ length: emitted }, (_, n) => query('classifier_emitted', `asked for, ${n}`)),
]

const DIGEST = 'Aria, Kael, the study.'
const SUMMARY = 'Aria hid the diary from Kael.'
const ONE = stack('', '', 0)
const THREE = stack(DIGEST, SUMMARY, 0)
const SIX = stack(DIGEST, SUMMARY, 3)
const DIGEST_ABSENT = stack('', SUMMARY, 2)

const contextOf = (queries: Queries, over: Partial<ColumnContext> = {}): ColumnContext => ({
  queries,
  ranker: RANKER_DEFAULTS,
  revived: new Set(),
  ...over,
})

function captured(type: RetrievalType, id: string): CaptureCandidate {
  const row = CAPTURES.scored().pools[type].find((candidate) => candidate.target_id === id)
  if (row === undefined) throw new Error(`scored() holds no ${type} row ${id}`)
  return row
}

const rowWith = (base: CaptureCandidate, over: RowFields): ScoreRow => ({
  captured: { ...base, ...over },
})

/** What a cell of the column headed `header` says for `row`. */
function cell(
  type: RetrievalType,
  header: string,
  row: ScoreRow,
  ctx: ColumnContext = contextOf(DIGEST_ABSENT),
): string {
  const column = columnSpecs(type, ctx).find((spec) => spec.header === header)
  if (column === undefined) throw new Error(`${type} has no ${header} column`)
  return column.text(row)
}

/** Seated when captured, over budget under the edit; each simulated value a cell shows differs. */
const resimulated = (): ScoreRow => ({
  captured: {
    ...captured('happenings', 'hp_seated'),
    sims: [0.71, null, 0.62, 0.52, 0.69],
    sim_blend: 0.68,
    recency_factor: 0.92,
    pin_signal: 0.25,
    chapters_old: 4,
    kw_boost_value: 0,
    chapter_boost_applied: false,
    final_score: 0.63,
    mmr_score: 0.47,
    mmr_rank: 0,
    selected: true,
    drop_reason: 'not_dropped',
  },
  simulated: {
    sim_blend: 0.55,
    recency_factor: 0.81,
    kw_boost_value: 0.2,
    bypass_triggered: false,
    final_score: 0.47,
    mmr_score: 0.31,
    mmr_rank: 2,
    selected: false,
    drop_reason: 'over_budget',
  },
  selectionFlip: 'dropped',
  scoreMoved: true,
  dropReasonChanged: true,
  bypassChanged: false,
})

describe('liveQueries', () => {
  it('leaves an absent slot out and keeps each live one at its stored index', () => {
    expect(liveQueries(DIGEST_ABSENT)).toEqual([
      { index: 0, header: 'Q1' },
      { index: 2, header: 'Q3' },
      { index: 3, header: 'Q4·1' },
      { index: 4, header: 'Q4·2' },
    ])
  })

  it('reads the same off a capture whose digest was absent', () => {
    expect(liveQueries(CAPTURES.scored().queries).map(({ header }) => header)).toEqual([
      'Q1',
      'Q3',
      'Q4·1',
      'Q4·2',
    ])
  })
})

describe('columnSpecs', () => {
  it.each<[RetrievalType, string[], string[]]>([
    ['entities', ['what'], ['blend', 'age', 'decay', 'keyword']],
    ['lore', ['priority'], ['blend', 'pin', 'keyword']],
    ['happenings', [], ['blend', 'age', 'decay', 'pin', 'keyword', 'chapterBoost']],
    ['threads', ['status'], ['blend', 'age', 'decay']],
    ['chapters', ['chapter'], ['blend', 'keyword']],
  ])('puts the outcome first for %s, with one, three and six live queries', (type, first, last) => {
    const idsWith = (queries: Queries) =>
      columnSpecs(type, contextOf(queries)).map((column) => column.id)
    const lead = ['result', 'score', 'rank', ...first]
    expect(idsWith(ONE)).toEqual([...lead, 'sim-0', ...last])
    expect(idsWith(THREE)).toEqual([...lead, 'sim-0', 'sim-1', 'sim-2', ...last])
    expect(idsWith(SIX)).toEqual([
      ...lead,
      'sim-0',
      'sim-1',
      'sim-2',
      'sim-3',
      'sim-4',
      'sim-5',
      ...last,
    ])
  })

  it('runs from 8 columns to 16, the name counted', () => {
    expect(columnSpecs('chapters', contextOf(ONE)).length + 1).toBe(8)
    expect(columnSpecs('entities', contextOf(SIX)).length + 1).toBe(15)
    expect(columnSpecs('happenings', contextOf(SIX)).length + 1).toBe(16)
  })

  it("heads happenings' columns as canon draws them", () => {
    expect(columnSpecs('happenings', contextOf(SIX)).map(({ header }) => header)).toEqual([
      'result',
      'score',
      'rank',
      'Q1',
      'Q2',
      'Q3',
      'Q4·1',
      'Q4·2',
      'Q4·3',
      'blend',
      'age (ch.)',
      'decay',
      'pin',
      'keyword',
      'chapter',
    ])
  })

  it('aligns words to the start and numbers to the end', () => {
    const startsOf = (type: RetrievalType) =>
      columnSpecs(type, contextOf(SIX))
        .filter(({ align }) => align === 'start')
        .map(({ id }) => id)
    expect(startsOf('entities')).toEqual(['result', 'what'])
    expect(startsOf('threads')).toEqual(['result', 'status'])
    expect(startsOf('happenings')).toEqual(['result'])
  })
})

describe('a similarity column', () => {
  it("reads its own query's value when a slot before it is absent", () => {
    const row = rowWith(captured('happenings', 'hp_seated'), {
      sims: [0.71, null, 0.62, 0.52, 0.69],
    })
    expect(cell('happenings', 'Q1', row)).toBe('0.71')
    expect(cell('happenings', 'Q3', row)).toBe('0.62')
    expect(cell('happenings', 'Q4·1', row)).toBe('0.52')
    expect(cell('happenings', 'Q4·2', row)).toBe('0.69')
  })

  it("reads a captured row's stored slot, the absent digest's place counted", () => {
    const row: ScoreRow = { captured: captured('happenings', 'hp_seated') }
    const ctx = contextOf(CAPTURES.scored().queries)
    expect(
      ['Q1', 'Q3', 'Q4·1', 'Q4·2'].map((header) => cell('happenings', header, row, ctx)),
    ).toEqual(['0.84', '0.79', '0.76', '0.77'])
  })

  it('says a missing value, a negative one and one that rounds to zero', () => {
    const row = rowWith(captured('happenings', 'hp_seated'), {
      sims: [null, null, -0.004, -0.12, 0.5],
    })
    expect(cell('happenings', 'Q1', row)).toBe('–')
    expect(cell('happenings', 'Q3', row)).toBe('0.00')
    expect(cell('happenings', 'Q4·1', row)).toBe('-0.12')
    expect(cell('happenings', 'Q4·2', row)).toBe('0.50')
  })
})

describe('the other cells', () => {
  it('shows the captured rank plus one, and none on a cut row', () => {
    const seated = captured('happenings', 'hp_seated')
    expect(cell('happenings', 'rank', rowWith(seated, { mmr_rank: 0 }))).toBe('1')
    expect(cell('happenings', 'rank', rowWith(seated, { mmr_rank: 7 }))).toBe('8')
    const cut = rowWith(seated, { mmr_rank: null, mmr_score: null, drop_reason: 'pre_filtered' })
    expect(cell('happenings', 'rank', cut)).toBe('')
  })

  it('says what each row was at capture', () => {
    const entity: CaptureCandidate = {
      ...captured('entities', 'en_character'),
      target_kind: 'entity',
      entity_kind: 'character',
      status: 'staged',
    }
    expect(cell('entities', 'kind · status', { captured: entity })).toBe('character · staged')
    expect(cell('threads', 'status', { captured: captured('threads', 'th_pending') })).toBe(
      'pending',
    )
    expect(cell('chapters', 'chapter', { captured: captured('chapters', 'ch_3') })).toBe('3')
  })

  it("rounds lore's priority, which its pin can't hold exactly", () => {
    expect(cell('lore', 'priority', { captured: captured('lore', 'lo_p29') })).toBe('29')
  })

  it('leaves age, decay and pin unsaid on a common-knowledge happening', () => {
    const row: ScoreRow = { captured: captured('happenings', 'hp_common') }
    expect(['age (ch.)', 'decay', 'pin'].map((header) => cell('happenings', header, row))).toEqual([
      '–',
      '–',
      '–',
    ])
  })

  it('shows the boost of the ranker values it is handed, on a boosted row alone', () => {
    const boosted: ScoreRow = { captured: captured('happenings', 'hp_boosted') }
    expect(cell('happenings', 'chapter', boosted)).toBe('× 1.3')
    const edited = contextOf(DIGEST_ABSENT, { ranker: { ...RANKER_DEFAULTS, chapterBoost: 2 } })
    expect(cell('happenings', 'chapter', boosted, edited)).toBe('× 2')
    const plain = rowWith(captured('happenings', 'hp_seated'), { chapter_boost_applied: false })
    expect(cell('happenings', 'chapter', plain, edited)).toBe('–')
  })

  it("reads a simulated row's outcome, blend, decay and keyword, and the rest as captured", () => {
    const row = resimulated()
    const columns = columnSpecs('happenings', contextOf(DIGEST_ABSENT))
    expect(Object.fromEntries(columns.map(({ header, text }) => [header, text(row)]))).toEqual({
      result: 'over budget',
      score: '0.47',
      rank: '3',
      Q1: '0.71',
      Q3: '0.62',
      'Q4·1': '0.52',
      'Q4·2': '0.69',
      blend: '0.55',
      'age (ch.)': '4',
      decay: '0.81',
      pin: '0.25',
      keyword: '0.20',
      chapter: '–',
    })
  })

  it('tones, mutes and speaks a simulated row by its new outcome', () => {
    const row = resimulated()
    const ctx = contextOf(DIGEST_ABSENT)
    const [result] = columnSpecs('happenings', ctx)
    expect(result.tone?.(row)).toBe('warning')
    expect(mutedRow(row)).toBe(true)
    expect(rowLabelOf(ctx)(row)).toBe('The ledger traded, over budget, score 0.47, rank 3')
  })

  it('leaves the keyword cell unsaid with no boost', () => {
    const row = rowWith(captured('lore', 'lo_plain'), { kw_boost_value: 0 })
    expect(cell('lore', 'keyword', row)).toBe('–')
  })
})

describe('results', () => {
  it.each<[DropReason, string, CellTone | null, boolean]>([
    ['not_dropped', '✓ seated', 'success', false],
    ['below_threshold', 'below threshold', null, true],
    ['over_budget', 'over budget', 'warning', true],
    ['candidate_too_large', 'too large for the budget', 'danger', true],
    ['pre_filtered', 'cut before ranking', null, true],
  ])('says %s as "%s"', (drop_reason, label, tone, muted) => {
    const row = rowWith(captured('happenings', 'hp_seated'), { drop_reason })
    const [result] = columnSpecs('happenings', contextOf(ONE))
    expect(resultLabel(drop_reason)).toBe(label)
    expect(result.text(row)).toBe(label)
    expect(result.tone?.(row)).toBe(tone)
    expect(mutedRow(row)).toBe(muted)
  })
})

describe('rowLabelOf', () => {
  const seated = rowWith(captured('happenings', 'hp_seated'), {
    display_name: "Linde's vow",
    final_score: 0.401,
    mmr_rank: 2,
    drop_reason: 'not_dropped',
  })

  it('says the name, the result, the score and the rank', () => {
    const label = rowLabelOf(contextOf(ONE))
    expect(label(seated)).toBe("Linde's vow, seated, score 0.40, rank 3")
  })

  it('says a revived row is one', () => {
    const label = rowLabelOf(contextOf(ONE, { revived: new Set([seated]) }))
    expect(label(seated)).toBe("Linde's vow, revived, seated, score 0.40, rank 3")
  })

  it('says no rank for a row cut before ranking', () => {
    const cut = rowWith(captured('happenings', 'hp_seated'), {
      display_name: 'The crypt',
      final_score: 0.12,
      mmr_rank: null,
      mmr_score: null,
      drop_reason: 'pre_filtered',
    })
    const label = rowLabelOf(contextOf(ONE))
    expect(label(cut)).toBe('The crypt, cut before ranking, score 0.12')
  })
})

describe('a result compared with the capture', () => {
  const comparing = (change: RowChange | null, over: Partial<ColumnContext> = {}): ColumnContext =>
    contextOf(DIGEST_ABSENT, { compare: { change: () => change }, ...over })

  /** The seated happening as captured with `before`, and as a result gives it with `after`. */
  function compared(
    before: Partial<SimulatedValues>,
    after: Partial<SimulatedValues> = {},
  ): ScoreRow {
    const was: CaptureCandidate = { ...captured('happenings', 'hp_seated'), ...before }
    const now: SimulatedValues = {
      sim_blend: was.sim_blend,
      recency_factor: was.recency_factor,
      kw_boost_value: was.kw_boost_value,
      bypass_triggered: was.bypass_triggered,
      final_score: was.final_score,
      mmr_score: was.mmr_score,
      mmr_rank: was.mmr_rank,
      selected: was.selected,
      drop_reason: was.drop_reason,
      ...after,
    }
    return {
      captured: was,
      simulated: now,
      selectionFlip: was.selected === now.selected ? null : now.selected ? 'seated' : 'dropped',
      scoreMoved: was.final_score !== now.final_score,
      dropReasonChanged: was.drop_reason !== now.drop_reason,
      bypassChanged: was.bypass_triggered !== now.bypass_triggered,
    }
  }

  /** What the three outcome cells carry beside their value. */
  function marksOf(ctx: ColumnContext, row: ScoreRow) {
    const [result, score, rank] = columnSpecs('happenings', ctx).map(
      ({ mark }) => mark?.(row) ?? null,
    )
    return { result, score, rank }
  }

  it('marks a dropped row in its three cells and says all of it in the label', () => {
    const row = resimulated()
    const ctx = comparing('dropped')
    expect(marksOf(ctx, row)).toEqual({
      result: { line: 'DROPPED' },
      score: { line: 'was 0.63', arrow: '▼' },
      rank: { line: 'was 1' },
    })
    expect(rowLabelOf(ctx)(row)).toBe(
      'The ledger traded, over budget, dropped, score 0.47, was 0.63, rank 3, was 1',
    )
  })

  it('marks a newly seated row, and leaves out what did not move', () => {
    const row = compared(
      { final_score: 0.4, mmr_rank: 4, selected: false, drop_reason: 'over_budget' },
      { final_score: 0.52, selected: true, drop_reason: 'not_dropped' },
    )
    const ctx = comparing('seated')
    expect(marksOf(ctx, row)).toEqual({
      result: { line: 'NEW' },
      score: { line: 'was 0.40', arrow: '▲' },
      rank: null,
    })
    expect(rowLabelOf(ctx)(row)).toBe(
      'The ledger traded, seated, new, score 0.52, was 0.40, rank 5',
    )
  })

  it('shows and says a rank that moved alone, with no mark on the result', () => {
    const row = compared({ final_score: 0.4, mmr_rank: 4 }, { mmr_rank: 6 })
    const ctx = comparing(null)
    expect(marksOf(ctx, row)).toEqual({ result: null, score: null, rank: { line: 'was 5' } })
    expect(rowLabelOf(ctx)(row)).toBe('The ledger traded, seated, score 0.40, rank 7, was 5')
  })

  /** One row of a real result, marked and named as its own section would. */
  function overResult(
    payload: ProbeCapturePayload,
    edit: SimulationEdit,
    type: RetrievalType,
    id: string,
  ) {
    const outcome = outcomeOf(payload, edit)
    if (outcome.kind !== 'result') throw new Error(`The edit gave no result: ${outcome.kind}`)
    const simulation = outcome.result.types[type]
    if (simulation.status === 'refused') throw new Error(`${type} was refused`)
    const { minScoreThreshold } = outcome.ranker
    const change = rowChanges(simulation.rows, {
      captured: payload.params.ranker.minScoreThreshold,
      simulated: minScoreThreshold,
    })
    const ctx = contextOf(payload.queries, {
      revived: revivedSet(simulation.rows, minScoreThreshold),
      compare: { change },
    })
    const row = simulation.rows.find(({ captured }) => captured.target_id === id)
    if (row === undefined) throw new Error(`${type} has no row ${id}`)
    const cells = columnSpecs(type, ctx)
      .slice(0, 3)
      .map(({ text }) => text(row))
    return { cells, marks: marksOf(ctx, row), label: rowLabelOf(ctx)(row) }
  }

  /** The same row's name with nothing compared. */
  function capturedLabel(payload: ProbeCapturePayload, type: RetrievalType, id: string): string {
    const rows = rowsOf(payload.pools[type])
    const revived = revivedSet(rows, payload.params.ranker.minScoreThreshold)
    const row = rows.find(({ captured }) => captured.target_id === id)
    if (row === undefined) throw new Error(`${type} has no row ${id}`)
    return rowLabelOf(contextOf(payload.queries, { revived }))(row)
  }

  it.each<[string, () => ProbeCapturePayload, SimulationEdit, string, string, string]>([
    [
      'another result on the same side of the seat',
      CAPTURES.revived,
      { budgets: { happenings: 1 } },
      'hp_oldvow',
      'The old vow, revived, over budget, score 0.08, rank 6',
      'The old vow, revived, too large for the budget, changed, score 0.08, rank 6',
    ],
    [
      'a revival mark that went',
      CAPTURES.revived,
      { ranker: { minScoreThreshold: 0 } },
      'hp_exempt',
      'The first promise, revived, seated, score 0.11, rank 5',
      'The first promise, seated, changed, score 0.11, rank 5',
    ],
    [
      'a revival mark that came',
      SIM_CASES.thresholdRevives.payload,
      SIM_CASES.thresholdRevives.edit,
      'hp_vow',
      'The old vow, seated, score 0.45, rank 2',
      'The old vow, revived, seated, changed, score 0.45, rank 2',
    ],
  ])('says %s in a word, on a light capture', (_, build, edit, id, before, after) => {
    const payload = build()
    expect(payload.capture_mode).toBe('light')
    expect(capturedLabel(payload, 'happenings', id)).toBe(before)
    const { marks, label } = overResult(payload, edit, 'happenings', id)
    expect(marks).toEqual({ result: { line: 'CHANGED' }, score: null, rank: null })
    expect(label).toBe(after)
  })

  it('says of a row the edit ranks its rank, and none before it', () => {
    const { payload, edit } = SIM_CASES.liftedUnderTheMinimum
    const { cells, marks, label } = overResult(payload(), edit, 'happenings', 'hp_tail')
    expect(cells).toEqual(['below threshold', '0.30', '162'])
    expect(marks).toEqual({
      result: { line: 'CHANGED' },
      score: { line: 'was 0.10', arrow: '▲' },
      rank: null,
    })
    expect(label).toBe('The oldest vow, below threshold, changed, score 0.30, was 0.10, rank 162')
  })

  // "score 0.21, was 197" would say the rank as the row's earlier score.
  it('shows the earlier rank of a row the edit cuts, and names it as a rank when spoken', () => {
    const { payload, edit } = SIM_CASES.liftedUnderTheMinimum
    const { cells, marks, label } = overResult(payload(), edit, 'happenings', 'hp_gen_160')
    expect(cells).toEqual(['cut before ranking', '0.21', ''])
    expect(marks).toEqual({ result: { line: 'CHANGED' }, score: null, rank: { line: 'was 197' } })
    expect(label).toBe('Harbour event 161, cut before ranking, changed, score 0.21, was rank 197')
  })

  it('says no earlier rank of a row cut on both sides', () => {
    const row = compared({
      final_score: 0.12,
      mmr_score: null,
      mmr_rank: null,
      selected: false,
      drop_reason: 'pre_filtered',
    })
    expect(rowLabelOf(comparing(null))(row)).toBe(
      'The ledger traded, cut before ranking, score 0.12',
    )
  })

  it('says a changed score in the word and in the score it was', () => {
    const { payload, edit } = SIM_CASES.scoreMoves
    const { marks, label } = overResult(payload(), edit, 'entities', 'en_up')
    expect(marks).toEqual({
      result: { line: 'CHANGED' },
      score: { line: 'was 0.55', arrow: '▲' },
      rank: { line: 'was 3' },
    })
    expect(label).toBe('Vael, seated, changed, score 0.69, was 0.55, rank 1, was 3')
  })

  it('leaves a score that moved by less than it shows unmarked and unsaid', () => {
    const row = compared({ final_score: 0.631, mmr_rank: 0 }, { final_score: 0.634 })
    const ctx = comparing(null)
    expect(marksOf(ctx, row).score).toBeNull()
    expect(rowLabelOf(ctx)(row)).toBe('The ledger traded, seated, score 0.63, rank 1')
  })

  it('never shows two equal scores in one cell, over a real result', () => {
    /** The arrows drawn over a result, and how many of its rows' exact scores moved. */
    function scoresUnder(payload: ProbeCapturePayload, edit: SimulationEdit) {
      const { types } = simulateCapture(payload, edit)
      const arrows = new Set<string | undefined>()
      let moved = 0
      for (const type of RETRIEVAL_TYPES) {
        const simulation = types[type]
        if (simulation.status === 'refused') throw new Error(`${type} was refused`)
        const score = columnSpecs(type, comparing(null)).find(({ id }) => id === 'score')!
        for (const row of simulation.rows) {
          if (row.captured.final_score !== row.simulated.final_score) moved += 1
          const mark = score.mark?.(row) ?? null
          if (mark === null) continue
          expect(mark.line).not.toBe(`was ${score.text(row)}`)
          arrows.add(mark.arrow)
        }
      }
      return { arrows, moved }
    }
    const { payload, edit } = SIM_CASES.scoreMoves
    expect(scoresUnder(payload(), edit).arrows).toEqual(new Set(['▲', '▼']))

    // Moved by too little to show: an exact comparison would mark them.
    const deep = CAPTURES.deep()
    const action = deep.params.ranker.weights.action + 1e-6
    const nudged = scoresUnder(deep, { ranker: { weights: { action } } })
    expect(nudged.moved).toBeGreaterThan(0)
    expect(nudged.arrows).toEqual(new Set())
  })

  it('reads a row with no change as it does with nothing compared', () => {
    const payload = CAPTURES.revived()
    const { happenings } = simulateCapture(payload, {}).types
    if (happenings.status !== 'simulated') throw new Error('Happenings was refused')
    const { rows } = happenings
    const revived = revivedSet(rows, payload.params.ranker.minScoreThreshold)
    expect(revived.size).toBe(3)
    const plain = contextOf(payload.queries, { revived })
    const ctx = comparing(null, { queries: payload.queries, revived })
    expect(rows.map((row) => rowLabelOf(ctx)(row))).toEqual(
      rows.map((row) => rowLabelOf(plain)(row)),
    )
    for (const row of rows) {
      expect(marksOf(ctx, row)).toEqual({ result: null, score: null, rank: null })
    }
  })

  it('marks nothing with nothing compared, whatever a row holds', () => {
    const specs = columnSpecs('happenings', contextOf(DIGEST_ABSENT))
    expect(specs.filter(({ mark }) => mark !== undefined)).toEqual([])
  })

  it("drops the result's own colour on a changed row alone", () => {
    const row = resimulated()
    const toneUnder = (change: RowChange | null) =>
      columnSpecs('happenings', comparing(change))[0].tone?.(row)
    expect(toneUnder(null)).toBe('warning')
    for (const change of ['seated', 'dropped', 'changed'] as const) {
      expect(toneUnder(change)).toBeNull()
    }
  })

  it('widens the score and the rank alone', () => {
    const widthsOf = (ctx: ColumnContext) =>
      columnSpecs('happenings', ctx).map(({ id, width }) => [id, width] as const)
    const plain = widthsOf(contextOf(DIGEST_ABSENT))
    const wide = widthsOf(comparing(null))
    expect(plain.slice(0, 3)).toEqual([
      ['result', 152],
      ['score', 50],
      ['rank', 44],
    ])
    expect(wide.slice(0, 3)).toEqual([
      ['result', 152],
      ['score', 72],
      ['rank', 68],
    ])
    expect(wide.slice(3)).toEqual(plain.slice(3))
  })

  it('shows an edited chapter boost in the digits its column holds, with no mark', () => {
    const boosted: ScoreRow = { captured: captured('happenings', 'hp_boosted') }
    const ctx = comparing(null, { ranker: { ...RANKER_DEFAULTS, chapterBoost: 1.2755 } })
    expect(cell('happenings', 'chapter', boosted, ctx)).toBe('× 1.28')
    const column = columnSpecs('happenings', ctx).find(({ id }) => id === 'chapterBoost')
    expect(column?.mark).toBeUndefined()
  })

  it('tones a row by its change', () => {
    expect((['seated', 'dropped', 'changed', null] as const).map(toneOfChange)).toEqual([
      'success',
      'danger',
      'warning',
      null,
    ])
  })
})
