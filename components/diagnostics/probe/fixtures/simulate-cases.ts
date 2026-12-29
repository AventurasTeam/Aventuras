import type { ProbeCapturePayload } from '@/lib/db'
import type { SimulationEdit } from '@/lib/probe'
import type { RetrievalType } from '@/lib/retrieval'

import {
  buildFixtureCapture,
  storedCaptureOf,
  type CaptureBuildOptions,
  type FixtureRow,
} from './build-capture'
import { CAPTURES, even, wordsOf } from './captures'

export type SimCase = {
  /** Frozen; built on first call. */
  payload: () => ProbeCapturePayload
  edit: SimulationEdit
}

function caseOf(build: () => ProbeCapturePayload, edit: SimulationEdit): SimCase {
  let built: ProbeCapturePayload | undefined
  return {
    payload: () => {
      built ??= build()
      return built
    },
    edit,
  }
}

/** One seated row and one under the minimum per type, whose results no edit here changes. */
const STILL: Readonly<Record<RetrievalType, readonly FixtureRow[]>> = {
  entities: [
    { id: 'en_still', name: 'Vael', sims: even(0.7) },
    { id: 'en_under', name: 'The salt docks', sims: even(0.05), entityKind: 'location' },
  ],
  lore: [
    { id: 'lo_still', name: 'The tide ledgers', sims: even(0.7) },
    { id: 'lo_under', name: 'Harbour tolls', sims: even(0.05) },
  ],
  happenings: [
    { id: 'hp_still', name: 'Linde’s vow', sims: even(0.7) },
    { id: 'hp_under', name: 'The spring flood', sims: even(0.05) },
  ],
  threads: [
    { id: 'th_still', name: 'Who sent the letter', sims: even(0.7) },
    { id: 'th_under', name: 'The bridge toll', sims: even(0.05), status: 'resolved' },
  ],
  chapters: [
    { id: 'ch_still', name: 'The drowned archive', sims: even(0.7), chapterNumber: 2 },
    { id: 'ch_under', name: 'Low water', sims: even(0.05), chapterNumber: 1 },
  ],
}

// Each costs 100 to 110 tokens, so 260 seats two, 350 three and the default budget all four.
const CROWD: readonly FixtureRow[] = [
  { id: 'en_crowd_1', name: 'Odo', sims: even(0.8), text: wordsOf(90) },
  { id: 'en_crowd_2', name: 'Brina', sims: even(0.7), text: wordsOf(90) },
  { id: 'en_crowd_3', name: 'Cass', sims: even(0.6), text: wordsOf(90) },
  { id: 'en_crowd_4', name: 'Dorrit', sims: even(0.5), text: wordsOf(90) },
]

/** One seated match of each kind, 45 to 60 tokens. At depth 1 no kind can reach the other. */
const matched = (cascadeMaxDepth: 1 | 2): Pick<CaptureBuildOptions, 'budgets' | 'keyword'> => ({
  budgets: { entities: 600 },
  keyword: {
    mode: 'inject',
    budgetShare: 0.25,
    cascade: true,
    cascadeMaxDepth,
    matches: [
      {
        type: 'entities',
        id: 'en_match',
        name: 'Maren',
        terms: ['ferrywoman'],
        priority: 40,
        text: wordsOf(40),
      },
      {
        type: 'lore',
        id: 'lo_match',
        name: 'The river rights',
        terms: ['accord'],
        priority: 60,
        text: wordsOf(40),
      },
    ],
  },
})
// The match and two ranked rows cost 250 to 305, a third row makes it 350 or more.
const TWO_BESIDE_THE_MATCH = 340

// 95 to 110 tokens each: 150 seats the first alone, the default 600 both.
const TWO_CHAPTERS: readonly FixtureRow[] = [
  {
    id: 'ch_first',
    name: 'The first flood',
    sims: even(0.8),
    text: wordsOf(90),
    chapterNumber: 1,
  },
  {
    id: 'ch_second',
    name: 'The long siege',
    sims: even(0.6),
    text: wordsOf(90),
    chapterNumber: 2,
  },
]
const INSIDE_THE_CHAPTERS: readonly FixtureRow[] = [
  { id: 'hp_first', name: 'The gate gave way', sims: even(0.6), occurredInChapter: 'ch_first' },
  { id: 'hp_second', name: 'The ledger found', sims: even(0.5), occurredInChapter: 'ch_second' },
]
const ONE_CHAPTER = 150

const thresholdRevives = (): CaptureBuildOptions => ({
  rows: {
    ...STILL,
    happenings: [
      ...STILL.happenings,
      // Past the bypass, and aged to a diversity score of 0.34: between the two minimums.
      { id: 'hp_vow', name: 'The old vow', sims: even(0.9), chaptersOld: 10 },
    ],
  },
})

const FIRST_DIRECTION = [1, 0, 0, 0, 0, 0, 0, 0]
// RISES is close to the action alone, FALLS to the other queries: action weight parts them.
const RISES = [0.9, 0.4, 0.4, 0.4]
const FALLS = [0.3, 0.8, 0.8, 0.8]

const scoreMoves = (): CaptureBuildOptions => ({
  mode: 'deep',
  queries: { emitted: [{}] },
  rows: {
    entities: [
      { id: 'en_up', name: 'Vael', sims: RISES },
      { id: 'en_down', name: 'The salt docks', sims: FALLS, entityKind: 'location' },
      { id: 'en_even', name: 'Maren', sims: even(0.6, 4) },
      { id: 'en_lost', name: 'Tobb', sims: [0.02, 0.4, 0.4, 0.4] },
    ],
    lore: [
      { id: 'lo_up', name: 'The tide ledgers', sims: RISES, pinSignal: 0.6 },
      { id: 'lo_down', name: 'Harbour tolls', sims: FALLS },
    ],
    happenings: [
      // One direction for these two, so the one picked first costs the other its diversity. The
      // edit puts hp_tide first, and only the bypass keeps hp_oath seated then.
      {
        id: 'hp_oath',
        name: 'The oath at the well',
        sims: even(0.9, 4),
        chaptersOld: 16,
        vector: FIRST_DIRECTION,
      },
      {
        id: 'hp_tide',
        name: 'The tide came early',
        sims: [0.7, 0.06, 0.06, 0.06],
        vector: FIRST_DIRECTION,
      },
      { id: 'hp_even', name: 'Linde’s vow', sims: even(0.6, 4) },
      { id: 'hp_down', name: 'The spring flood', sims: FALLS },
    ],
    threads: [
      { id: 'th_up', name: 'Who sent the letter', sims: RISES },
      { id: 'th_down', name: 'The bridge toll', sims: FALLS, status: 'resolved' },
    ],
    chapters: [
      { id: 'ch_up', name: 'The drowned archive', sims: RISES, chapterNumber: 2 },
      { id: 'ch_down', name: 'Low water', sims: FALLS, chapterNumber: 1 },
    ],
  },
})

const rankOnly = (): CaptureBuildOptions => ({
  mode: 'deep',
  rows: {
    ...STILL,
    entities: [
      { id: 'en_warden', name: 'The bell warden', sims: even(0.8), vector: FIRST_DIRECTION },
      // The warden's direction: diversity ranks it behind the ferrywoman, its score ahead of her.
      { id: 'en_deputy', name: 'The warden’s deputy', sims: even(0.75), vector: FIRST_DIRECTION },
      { id: 'en_ferry', name: 'The ferrywoman', sims: even(0.5) },
      { id: 'en_under', name: 'The salt docks', sims: even(0.05), entityKind: 'location' },
    ],
  },
})

/** Generated rows for a pool past the ranker's cut of 200, whatever its named rows. */
const PAST_THE_CUT = 229
// Each pool's last row as captured, first under the edit: 0.10 at most beside generated 0.12-0.96,
// 1.00 boosted. No keyword boosts a thread, so its edit drops decay: 0.90 beside at most 0.80.
const TAIL: Readonly<Record<RetrievalType, FixtureRow>> = {
  entities: {
    id: 'en_tail',
    name: 'The first harbourmaster',
    sims: even(0),
    keywordHit: true,
  },
  lore: { id: 'lo_tail', name: 'The founding charter', sims: even(0), keywordHit: true },
  happenings: { id: 'hp_tail', name: 'The oldest vow', sims: even(0), keywordHit: true },
  threads: {
    id: 'th_tail',
    name: 'The unpaid passage',
    sims: even(0.9),
    status: 'resolved',
    chaptersOld: 100,
  },
  chapters: {
    id: 'ch_tail',
    name: 'Before the wall',
    sims: even(0),
    keywordHit: true,
    chapterNumber: 230,
  },
}
const LIFT: SimulationEdit = { ranker: { kwBoost: 1 } }

// Generated vectors lie close together, so diversity takes a row of 0.30 far under the minimum.
const LIFT_A_LITTLE: SimulationEdit = { ranker: { kwBoost: 0.3 } }

const liftedUnderTheMinimum = (): CaptureBuildOptions => ({
  mode: 'deep',
  pools: { happenings: PAST_THE_CUT },
  rows: { ...STILL, happenings: [TAIL.happenings] },
})

const refusedExemptRow = (): CaptureBuildOptions => ({
  mode: 'deep',
  pools: { happenings: PAST_THE_CUT },
  rows: {
    ...STILL,
    // Past the bypass and so old that it scores 0.10 as captured, its keyword match included.
    happenings: [{ ...TAIL.happenings, sims: even(0.9), chaptersOld: 100 }],
  },
})

const refusedOne = (): CaptureBuildOptions => ({
  mode: 'deep',
  pools: { happenings: PAST_THE_CUT },
  rows: {
    ...STILL,
    entities: [
      ...STILL.entities,
      // Under the minimum with the captured boost, so the edit also shows in a type it can answer.
      { id: 'en_named', name: 'The locksmith', sims: even(0.05), keywordHit: true },
    ],
    happenings: [TAIL.happenings],
  },
})

const refusedChapters = (): CaptureBuildOptions => ({
  mode: 'deep',
  pools: { chapters: PAST_THE_CUT },
  rows: {
    ...STILL,
    happenings: [
      ...STILL.happenings,
      { id: 'hp_siege', name: 'The gate held', sims: even(0.5), occurredInChapter: 'ch_top' },
    ],
    chapters: [
      TAIL.chapters,
      // Over every generated row, so it is always seated.
      { id: 'ch_top', name: 'The long siege', sims: even(0.9), chapterNumber: 231 },
    ],
  },
})

const refusedChaptersAndHappenings = (): CaptureBuildOptions => ({
  mode: 'deep',
  pools: { chapters: PAST_THE_CUT, happenings: PAST_THE_CUT },
  rows: { ...STILL, chapters: [TAIL.chapters], happenings: [TAIL.happenings] },
})

const refusedEntitiesAndHappenings = (): CaptureBuildOptions => ({
  mode: 'deep',
  pools: { entities: PAST_THE_CUT, happenings: PAST_THE_CUT },
  rows: { ...STILL, entities: [TAIL.entities], happenings: [TAIL.happenings] },
  keyword: {
    mode: 'inject',
    matches: [
      {
        type: 'entities',
        id: 'en_match',
        name: 'Maren',
        terms: ['ferrywoman'],
        priority: 40,
        text: wordsOf(40),
      },
    ],
  },
})

const refusedBesideMovedChapters = (): CaptureBuildOptions => ({
  mode: 'deep',
  pools: { entities: PAST_THE_CUT },
  rows: { entities: [TAIL.entities], chapters: TWO_CHAPTERS },
})

const refusedAll = (): CaptureBuildOptions => ({
  mode: 'deep',
  pools: {
    entities: PAST_THE_CUT,
    lore: PAST_THE_CUT,
    happenings: PAST_THE_CUT,
    threads: PAST_THE_CUT,
    chapters: PAST_THE_CUT,
  },
  rows: {
    entities: [TAIL.entities],
    lore: [TAIL.lore],
    happenings: [TAIL.happenings],
    threads: [TAIL.threads],
    chapters: [TAIL.chapters],
  },
})

// Through storage: JSON is what turns the NaN a bad budget is into null.
const nullBudget = (): ProbeCapturePayload =>
  storedCaptureOf(
    buildFixtureCapture({
      budgets: { lore: Number.NaN },
      rows: {
        ...STILL,
        // 95 to 110 tokens each: the repair's 150 seats one of the two the pass seated.
        lore: [
          { id: 'lo_first', name: 'The tide ledgers', sims: even(0.8), text: wordsOf(90) },
          { id: 'lo_second', name: 'Harbour tolls', sims: even(0.6), text: wordsOf(90) },
        ],
      },
    }),
  ).payload

const withoutCost =
  (id: string) =>
  (payload: ProbeCapturePayload): ProbeCapturePayload => ({
    ...payload,
    pools: {
      ...payload.pools,
      lore: payload.pools.lore.map((row) =>
        row.target_id === id ? { ...row, tokens_estimated: null } : row,
      ),
    },
  })

/** A capture and an edit per result a screen has to draw. The test beside this pins each result. */
export const SIM_CASES: Record<
  | 'dropTwo'
  | 'raiseOne'
  | 'thresholdRevives'
  | 'keywordSeatsOne'
  | 'keywordSeatsBoth'
  | 'chapterBoost'
  | 'threeMarked'
  | 'overspend'
  | 'scoreMoves'
  | 'rankOnly'
  | 'liftedUnderTheMinimum'
  | 'refusedOne'
  | 'refusedChapters'
  | 'refusedChaptersAndHappenings'
  | 'refusedEntitiesAndHappenings'
  | 'refusedBesideMovedChapters'
  | 'refusedAll'
  | 'refusedExemptRow'
  | 'rowWithoutCost',
  SimCase
> & {
  /** `edit` is empty and refuses; `repair` sets the lore budget and gives a result. */
  nullBudget: SimCase & { repair: SimulationEdit }
} = {
  dropTwo: caseOf(() => buildFixtureCapture({ rows: { ...STILL, entities: CROWD } }), {
    budgets: { entities: 260 },
  }),
  raiseOne: caseOf(
    () =>
      buildFixtureCapture({
        budgets: { entities: 350 },
        rows: { ...STILL, entities: CROWD },
      }),
    { budgets: { entities: 1200 } },
  ),
  thresholdRevives: caseOf(() => buildFixtureCapture(thresholdRevives()), {
    ranker: { minScoreThreshold: 0.5 },
  }),
  keywordSeatsOne: caseOf(
    () => buildFixtureCapture({ ...matched(1), rows: { ...STILL, entities: CROWD } }),
    { budgets: { entities: TWO_BESIDE_THE_MATCH } },
  ),
  keywordSeatsBoth: caseOf(() => CAPTURES.keyword(), {
    budgets: { entities: TWO_BESIDE_THE_MATCH },
  }),
  chapterBoost: caseOf(
    () =>
      buildFixtureCapture({
        rows: { ...STILL, chapters: TWO_CHAPTERS, happenings: INSIDE_THE_CHAPTERS },
      }),
    { budgets: { chapters: ONE_CHAPTER } },
  ),
  threeMarked: caseOf(
    () =>
      buildFixtureCapture({
        ...matched(2),
        rows: {
          ...STILL,
          entities: CROWD,
          chapters: TWO_CHAPTERS,
          happenings: INSIDE_THE_CHAPTERS,
        },
      }),
    { budgets: { entities: TWO_BESIDE_THE_MATCH, chapters: ONE_CHAPTER } },
  ),
  overspend: caseOf(() => CAPTURES.light(), { budgets: { lore: 1 } }),
  scoreMoves: caseOf(() => buildFixtureCapture(scoreMoves()), {
    ranker: { weights: { action: 1 } },
  }),
  rankOnly: caseOf(() => buildFixtureCapture(rankOnly()), { ranker: { lambdaDiv: 1 } }),
  liftedUnderTheMinimum: caseOf(() => buildFixtureCapture(liftedUnderTheMinimum()), LIFT_A_LITTLE),
  refusedOne: caseOf(() => buildFixtureCapture(refusedOne()), LIFT),
  refusedChapters: caseOf(() => buildFixtureCapture(refusedChapters()), LIFT),
  refusedChaptersAndHappenings: caseOf(
    () => buildFixtureCapture(refusedChaptersAndHappenings()),
    LIFT,
  ),
  refusedEntitiesAndHappenings: caseOf(
    () => buildFixtureCapture(refusedEntitiesAndHappenings()),
    LIFT,
  ),
  refusedBesideMovedChapters: caseOf(() => buildFixtureCapture(refusedBesideMovedChapters()), {
    ...LIFT,
    budgets: { chapters: ONE_CHAPTER },
  }),
  refusedAll: caseOf(() => buildFixtureCapture(refusedAll()), {
    ranker: { ...LIFT.ranker, lambda: { threads: 0 } },
  }),
  refusedExemptRow: caseOf(() => buildFixtureCapture(refusedExemptRow()), LIFT_A_LITTLE),
  nullBudget: { ...caseOf(nullBudget, {}), repair: { budgets: { lore: 150 } } },
  rowWithoutCost: caseOf(
    () => buildFixtureCapture({ rows: STILL, patch: withoutCost('lo_still') }),
    {},
  ),
}
