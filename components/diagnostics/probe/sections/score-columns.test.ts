import { describe, expect, it } from 'vitest'

import type { CaptureCandidate, DropReason, ProbeCapturePayload } from '@/lib/db'
import { RANKER_DEFAULTS, type QuerySource, type RetrievalType } from '@/lib/retrieval'

import {
  columnSpecs,
  liveQueries,
  mutedRow,
  resultLabel,
  rowLabelOf,
  type CellTone,
  type ColumnContext,
} from './score-columns'
import type { ScoreRow } from './score-rows'
import { CAPTURES } from '../fixtures/captures'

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
    expect(rowLabelOf('happenings', ctx)(row)).toBe(
      'The ledger traded, over budget, score 0.47, rank 3',
    )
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
    const label = rowLabelOf('happenings', contextOf(ONE))
    expect(label(seated)).toBe("Linde's vow, seated, score 0.40, rank 3")
  })

  it('says a revived row is one', () => {
    const label = rowLabelOf('happenings', contextOf(ONE, { revived: new Set([seated]) }))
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
    const label = rowLabelOf('happenings', contextOf(ONE))
    expect(label(cut)).toBe('The crypt, cut before ranking, score 0.12')
  })
})
