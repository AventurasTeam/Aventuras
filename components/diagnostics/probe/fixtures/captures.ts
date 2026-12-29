import type { CaptureFailureStage, ProbeCapturePayload } from '@/lib/db'

import { buildFixtureCapture, TIMING_MIX, type CaptureBuildOptions } from './build-capture'

type Rows = NonNullable<CaptureBuildOptions['rows']>

// One token a word, and a row adds at most 20: the budgets below leave wider room than that.
const WORDS =
  'the old bell rings over the town and the river runs past the stone wall at night'.split(' ')
/** A text of `count` tokens. */
export const wordsOf = (count: number): string =>
  Array.from({ length: count }, (_, i) => WORDS[i % WORDS.length]).join(' ')

/** The same similarity to every query, which no weight moves. */
export const even = (similarity: number, queries = 3): number[] =>
  Array.from({ length: queries }, () => similarity)

const FLOOR: NonNullable<CaptureBuildOptions['floor']> = [
  { source: 'scene_entity', name: 'Aria', text: 'A cartographer who came back for the letter.' },
  { source: 'scene_entity', name: 'Kael', text: 'He has known where the key is since spring.' },
  { source: 'current_location', name: 'The study', text: 'One desk, one locked drawer.' },
  { source: 'scene_faction', name: 'House Eldrin', text: 'It holds the valley and its seals.' },
  { source: 'held_item', name: 'Brass key', text: 'It opens one drawer.' },
  { source: 'held_item', name: 'Sealed letter', text: 'The wax is unbroken.' },
  { source: 'loose_item', name: 'Oil lamp', text: 'It has burned all night.' },
  { source: 'active_thread', name: 'The locked letter', text: 'Who wrote it, and to whom.' },
  { source: 'always', kind: 'entity', name: 'The archivist', text: 'She keeps every ledger.' },
  { source: 'always', kind: 'lore', name: 'The flood accord', text: 'No house may dam the river.' },
  { source: 'always', kind: 'thread', name: 'The long debt', text: 'It falls due at midwinter.' },
]
// A scene row would feed Q2, so a capture without Q2 has only rows that are always injected.
const PINNED_FLOOR = FLOOR.filter((row) => row.source === 'always')

// One row a type seats and one it drops, the dropped one stored first.
function plainRows(queries = 3): Rows {
  const near = [0.72, 0.68, 0.7, 0.66, 0.64, 0.62].slice(0, queries)
  const far = [0.1, 0.08, 0.06, 0.09, 0.07, 0.05].slice(0, queries)
  return {
    entities: [
      { id: 'en_far', name: 'The salt docks', sims: far, entityKind: 'location' },
      { id: 'en_near', name: 'Vael', sims: near, status: 'staged', chaptersOld: 1 },
    ],
    lore: [
      { id: 'lo_far', name: 'Harbour tolls', sims: far, pinSignal: 0.1 },
      {
        id: 'lo_near',
        name: 'The tide ledgers',
        sims: near,
        pinSignal: 0.6,
        text: 'Kept in 潮 script, one line a day, each page sealed with a 🌊.',
      },
    ],
    happenings: [
      { id: 'hp_far', name: 'The spring flood', sims: far, commonKnowledge: true },
      { id: 'hp_near', name: 'Linde’s vow', sims: near, chaptersOld: 2, pinSignal: 0.2 },
    ],
    threads: [
      { id: 'th_far', name: 'The bridge toll', sims: far, status: 'resolved', chaptersOld: 3 },
      { id: 'th_near', name: 'Who sent the letter', sims: near, status: 'pending' },
    ],
    chapters: [
      { id: 'ch_far', name: 'Low water', sims: far, chapterNumber: 1 },
      { id: 'ch_near', name: 'The drowned archive', sims: near, chapterNumber: 2 },
    ],
  }
}

const lightOptions = (): CaptureBuildOptions => ({
  rows: plainRows(),
  floor: FLOOR,
  keyword: {
    mode: 'inject',
    matches: [
      { type: 'lore', id: 'lo_match', name: 'Drawer locks', terms: ['locksmith'], priority: 60 },
    ],
  },
})

function scoredOptions(): CaptureBuildOptions {
  // Q2 is absent, so its place is null on every row.
  const sims = (action: number, summary: number, first: number, second: number) => [
    action,
    null,
    summary,
    first,
    second,
  ]
  const under = sims(0.1, 0.08, 0.09, 0.07)
  return {
    queries: { digest: false, emitted: [{ redundancy: 0.1 }, { redundancy: 0.8 }] },
    floor: PINNED_FLOOR,
    budgets: { happenings: 300 },
    rows: {
      entities: [
        {
          id: 'en_faction',
          name: 'The tide guild',
          sims: under,
          entityKind: 'faction',
          status: 'staged',
        },
        {
          id: 'en_item',
          name: 'The salt map',
          sims: sims(0.52, 0.5, 0.48, 0.46),
          entityKind: 'item',
        },
        { id: 'en_character', name: 'Maren', sims: sims(0.72, 0.7, 0.68, 0.66) },
        {
          id: 'en_location',
          name: 'The gallery',
          sims: sims(0.62, 0.6, 0.58, 0.56),
          entityKind: 'location',
          status: 'staged',
        },
      ],
      lore: [
        { id: 'lo_plain', name: 'Harbour bells', sims: sims(0.42, 0.4, 0.38, 0.36) },
        {
          id: 'lo_p29',
          name: 'The river rights',
          sims: sims(0.52, 0.5, 0.48, 0.46),
          pinSignal: 0.29,
        },
      ],
      happenings: [
        {
          id: 'hp_common',
          name: 'The bridge fell',
          sims: sims(0.56, 0.54, 0.52, 0.5),
          text: wordsOf(8),
          commonKnowledge: true,
        },
        {
          id: 'hp_seated',
          name: 'The ledger traded',
          sims: sims(0.84, 0.79, 0.76, 0.77),
          text: wordsOf(8),
          chaptersOld: 2,
        },
        {
          id: 'hp_over',
          name: 'The long inquest',
          sims: sims(0.42, 0.4, 0.38, 0.36),
          text: wordsOf(230),
        },
        {
          id: 'hp_kw',
          name: 'The locksmith paid',
          sims: sims(0.62, 0.6, 0.58, 0.56),
          text: wordsOf(8),
          chaptersOld: 1,
          keywordHit: true,
        },
        {
          id: 'hp_boosted',
          name: 'The archive sealed',
          sims: sims(0.52, 0.5, 0.48, 0.46),
          text: wordsOf(8),
          chaptersOld: 1,
          occurredInChapter: 'ch_3',
        },
        {
          id: 'hp_big',
          name: 'The whole trial',
          sims: sims(0.66, 0.64, 0.65, 0.63),
          text: wordsOf(400),
        },
        {
          id: 'hp_pinned',
          name: 'The oath at the well',
          sims: sims(0.72, 0.7, 0.68, 0.66),
          text: wordsOf(8),
          chaptersOld: 6,
          pinSignal: 0.5,
        },
      ],
      threads: [
        { id: 'th_resolved', name: 'The bridge toll', sims: under, status: 'resolved' },
        {
          id: 'th_pending',
          name: 'The second seal',
          sims: sims(0.62, 0.6, 0.58, 0.56),
          status: 'pending',
        },
      ],
      chapters: [
        { id: 'ch_7', name: 'High water', sims: under, chapterNumber: 7 },
        {
          id: 'ch_3',
          name: 'The sealed archive',
          sims: sims(0.62, 0.6, 0.58, 0.56),
          chapterNumber: 3,
        },
      ],
    },
  }
}

const revivedOptions = (): CaptureBuildOptions => ({
  budgets: { happenings: 300 },
  rows: {
    happenings: [
      { id: 'hp_after', name: 'A passing cart', sims: even(0.07), text: wordsOf(8) },
      {
        id: 'hp_oldvow',
        name: 'The old vow',
        sims: even(0.91),
        text: wordsOf(230),
        chaptersOld: 35,
      },
      { id: 'hp_fresh', name: 'The drawer opened', sims: even(0.95), text: wordsOf(8) },
      { id: 'hp_low', name: 'A stall closed', sims: even(0.19), text: wordsOf(8) },
      {
        id: 'hp_exempt',
        name: 'The first promise',
        sims: even(0.9),
        text: wordsOf(8),
        chaptersOld: 30,
      },
      {
        id: 'hp_mild',
        name: 'The key was copied',
        sims: even(0.9),
        text: wordsOf(8),
        chaptersOld: 11,
      },
      {
        id: 'hp_floor',
        name: 'The letter was written',
        sims: even(0.99),
        text: wordsOf(8),
        chaptersOld: 40,
      },
    ],
  },
})

const revivedPairOptions = (): CaptureBuildOptions => ({
  rows: {
    happenings: [
      { id: 'hp_plain', name: 'A stall closed', sims: even(0.19) },
      {
        id: 'hp_old',
        name: 'The old vow',
        sims: even(0.9),
        chaptersOld: 23,
        // Opposed to hp_plain's, so its diversity penalty is negative and lifts it.
        vector: [-1, 0, 0, 0, 0, 0, 0, 0],
      },
    ],
  },
})

function keywordOptions(): CaptureBuildOptions {
  const smuggler = { id: 'en_kw_cut_pooled', name: 'Tobb', text: wordsOf(150) }
  return {
    budgets: { entities: 600, lore: 400 },
    // The lighthouse is named by the seated match's own text alone, so its match comes a cascade
    // later, behind lower priorities.
    scanText: 'Ask the ferrywoman what the smuggler carried, and whether the accord covers tithe.',
    keyword: {
      mode: 'inject',
      budgetShare: 0.25,
      cascade: true,
      cascadeMaxDepth: 2,
      matches: [
        {
          type: 'entities',
          id: 'en_kw_seated',
          name: 'Maren',
          terms: ['ferrywoman'],
          priority: 40,
          text: `${wordsOf(50)}. She keeps the lighthouse.`,
        },
        { ...smuggler, type: 'entities', terms: ['smuggler'], priority: 20, alsoInPool: true },
        {
          type: 'entities',
          id: 'en_kw_cut_unpooled',
          name: 'Ysolde',
          terms: ['lighthouse'],
          priority: 70,
          text: wordsOf(150),
        },
        {
          type: 'lore',
          id: 'lo_kw_seated',
          name: 'The river rights',
          terms: ['accord'],
          priority: 60,
          text: wordsOf(40),
        },
        {
          type: 'lore',
          id: 'lo_kw_cut_unpooled',
          name: 'Harbour dues',
          terms: ['tithe'],
          priority: 30,
          text: wordsOf(120),
        },
      ],
    },
    rows: {
      entities: [
        { ...smuggler, sims: even(0.3) },
        { id: 'en_ranked_1', name: 'Odo', sims: even(0.8), text: wordsOf(90) },
        { id: 'en_ranked_2', name: 'Brina', sims: even(0.7), text: wordsOf(90) },
        { id: 'en_ranked_3', name: 'Cass', sims: even(0.6), text: wordsOf(90) },
        { id: 'en_ranked_4', name: 'Dorrit', sims: even(0.5), text: wordsOf(90) },
      ],
      lore: [{ id: 'lo_ranked', name: 'Harbour bells', sims: even(0.6), text: wordsOf(20) }],
    },
  }
}

const failedPass = (failure: NonNullable<CaptureBuildOptions['failure']>): ProbeCapturePayload =>
  buildFixtureCapture({
    rows: plainRows(5),
    queries: { emitted: [{ redundancy: 0.1 }, { redundancy: 0.8 }] },
    floor: FLOOR,
    budgets: { entities: 600 },
    keyword: {
      mode: 'inject',
      budgetShare: 0.25,
      matches: [
        {
          type: 'entities',
          id: 'en_match_seated',
          name: 'Maren',
          terms: ['ferrywoman'],
          priority: 50,
          text: wordsOf(50),
        },
        {
          type: 'entities',
          id: 'en_match_cut',
          name: 'Tobb',
          terms: ['smuggler'],
          priority: 20,
          text: wordsOf(150),
        },
      ],
    },
    failure,
  })

type RedundancyPair = readonly [ratio: number | null, k: number | null]

// Three emitted queries, their pairs set by place in the stored list: 0 is Q1, 3 to 5 are the Q4s.
const pairedPass = (pairs: Partial<Record<number, RedundancyPair>>): ProbeCapturePayload =>
  buildFixtureCapture({
    rows: plainRows(6),
    queries: { emitted: [{}, {}, {}] },
    patch: (payload) => ({
      ...payload,
      queries: payload.queries.map((query, i) => {
        const pair = pairs[i]
        return pair === undefined ? query : { ...query, redundancy: pair[0], redundancy_k: pair[1] }
      }),
    }),
  })

// Built on first call: ranking and token counts at module load would slow every importer.
const built = new Map<string, ProbeCapturePayload>()
function once(key: string, build: () => ProbeCapturePayload): ProbeCapturePayload {
  const payload = built.get(key) ?? build()
  built.set(key, payload)
  return payload
}

export const CAPTURES: {
  light(): ProbeCapturePayload
  deep(): ProbeCapturePayload
  scored(): ProbeCapturePayload
  revived(): ProbeCapturePayload
  revivedPair(): ProbeCapturePayload
  keyword(): ProbeCapturePayload
  firstTurn(): ProbeCapturePayload
  preFilterTail(): ProbeCapturePayload
  fullScale(): ProbeCapturePayload
  zeroBudget(): ProbeCapturePayload
  failedAt(stage: CaptureFailureStage, detail?: string): ProbeCapturePayload
  failedAfterRanking(): ProbeCapturePayload
  invalidRedundancy(): ProbeCapturePayload
  invalidCounts(): ProbeCapturePayload
  timing(dimension: 384 | 768 | 8): ProbeCapturePayload
} = {
  light: () => once('light', () => buildFixtureCapture(lightOptions())),
  deep: () => once('deep', () => buildFixtureCapture({ ...lightOptions(), mode: 'deep' })),
  scored: () => once('scored', () => buildFixtureCapture(scoredOptions())),
  revived: () => once('revived', () => buildFixtureCapture(revivedOptions())),
  revivedPair: () => once('revivedPair', () => buildFixtureCapture(revivedPairOptions())),
  keyword: () => once('keyword', () => buildFixtureCapture(keywordOptions())),
  firstTurn: () =>
    once('firstTurn', () =>
      buildFixtureCapture({ queries: { digest: false, summary: false }, floor: PINNED_FLOOR }),
    ),
  preFilterTail: () =>
    once('preFilterTail', () =>
      buildFixtureCapture({
        mode: 'deep',
        pools: { happenings: 229 },
        rows: {
          happenings: [
            { id: 'hp_cutflag', name: 'The oldest vow', sims: [0.92, 0.9, 0.88], chaptersOld: 40 },
          ],
        },
      }),
    ),
  fullScale: () =>
    once('fullScale', () =>
      buildFixtureCapture({
        pools: { happenings: 1250 },
        queries: { emitted: [{ redundancy: 0.1 }, { redundancy: 0.3 }, { redundancy: 0.3 }] },
      }),
    ),
  zeroBudget: () =>
    once('zeroBudget', () =>
      buildFixtureCapture({
        rows: plainRows(4),
        queries: { emitted: [{}] },
        budgets: { threads: 0 },
      }),
    ),
  failedAt: (stage, detail) => {
    const unresolved = stage === 'resolve'
    const text =
      detail ?? (unresolved ? 'No embedder is set for this story.' : 'The database is locked.')
    return once(`failedAt ${stage} ${text}`, () =>
      failedPass({ stage, reason: unresolved ? 'init' : 'unexpected', detail: text }),
    )
  },
  failedAfterRanking: () =>
    once('failedAfterRanking', () =>
      failedPass({
        stage: 'rank_all',
        reason: 'unexpected',
        detail: 'The database is locked.',
        afterRanking: true,
      }),
    ),
  invalidRedundancy: () =>
    once('invalidRedundancy', () =>
      pairedPass({ 0: [0.5, 10], 3: [0.4, null], 4: [1.2, 11], 5: [1.2, 10] }),
    ),
  invalidCounts: () =>
    once('invalidCounts', () => pairedPass({ 3: [0.5, 11], 4: [0.5, 3], 5: [0.75, 4] })),
  timing: (dimension) =>
    once(`timing ${dimension}`, () =>
      buildFixtureCapture({ pools: TIMING_MIX, mode: 'deep', dimension }),
    ),
}
