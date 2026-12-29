import {
  chapters,
  entities,
  happeningAwareness,
  happenings,
  lore,
  storyEntries,
  threads,
  type EntityKind,
  type ProbeCapturePayload,
  type StorySettings,
  type ThreadStatus,
} from '@/lib/db'
import { makeEntity } from '@/lib/list-modules/__tests__/fixtures'
import {
  countTokens,
  entityRenderedText,
  measuredEntity,
  rankAll,
  rankPerType,
  RANKER_DEFAULTS,
  runRetrieval,
  tokenCost,
  type Candidate,
  type KeywordInjection,
  type QueryAll,
  type QuerySlot,
  type QueryStack,
  type RankedType,
  type RankerParams,
  type RetrievalSuccess,
  type RetrievalType,
} from '@/lib/retrieval'
import { perType, retrievalSuccess } from '@/lib/retrieval/__tests__/outcome'
import { queryAllOf } from '@/lib/retrieval/__tests__/query-all'
import { loadChapterRanges } from '@/lib/retrieval/source-rows'
import { NO_ENTITY_VIEWS } from '@/lib/world'

import { decodeCapture } from '../read'
import { writeProbeCapture } from '../writer'
import { captureInput, queryStack, seededDb, settings, storedRow, successCapture } from './fixtures'

export type RankInputs = {
  params: RankerParams
  budgets: Record<RetrievalType, number>
  querySlots: readonly QuerySlot[]
  chapterRanges: ReadonlyMap<string, ReadonlySet<string>>
  /** The chapters that won budget in the captured pass; happenings were ranked with it. */
  matchedChapterIds: ReadonlySet<string>
  keywordInjected: Partial<Record<RetrievalType, readonly KeywordInjection[]>>
}

export type SimFixture = {
  name: string
  light: ProbeCapturePayload
  deep: ProbeCapturePayload
  /** The pools the production ranker ranked, vectors included: the oracle's input. */
  pools: Record<RetrievalType, readonly Candidate[]>
  inputs: RankInputs
}

export type InjectOptions = { cascade: boolean; cascadeMaxDepth: number; entityOnly?: boolean }

type SeededDb = Awaited<ReturnType<typeof seededDb>>

export type StoryExtension = {
  lore?: readonly { id: string; title: string; body: string; keywords?: string[] }[]
  /** Extra KNN rows: [id, x, y], as HITS holds. */
  hits?: readonly (readonly [id: string, x: number, y: number])[]
}

const unit = (...xs: number[]): Float32Array => {
  const n = Math.hypot(...xs)
  return Float32Array.from(xs, (x) => x / n)
}

const BRANCH = 'br_a'
const ROW = { branchId: BRANCH, createdAt: 1, updatedAt: 1, embeddingStale: 0 as const }
const HITS: readonly (readonly [id: string, x: number, y: number])[] = [
  ['hap_old', 1, 0.1],
  ['hap_open', 1, 0.4],
  ['hap_shared', 1, 0.7],
  ['hap_common', 0.9, 0.3],
  ['char_gone', 0.9, 0.2],
  ['char_near', 0.8, 0.5],
  ['th_done', 1, 0.3],
  ['th_open', 0.7, 0.6],
]
const blob = (x: number, y: number): Uint8Array => new Uint8Array(unit(x, y).buffer)

// Chapters 1-3 are closed, so 4 is open; ages come from the stamp join, awareness rows and store
// states (parity.test.ts → "a pass whose rows decay").
export async function seedDecayingStory(extension: StoryExtension = {}): Promise<SeededDb> {
  const seeded = await seededDb()
  const { db } = seeded
  await db.insert(storyEntries).values(
    ['e_ch1', 'e_ch2', 'e_ch3', 'e_open'].map((id, i) => ({
      id,
      branchId: BRANCH,
      position: i + 1,
      kind: i === 0 ? ('opening' as const) : ('ai_reply' as const),
      content: id,
      chapterId: i < 3 ? `chap_${i + 1}` : null,
      createdAt: 1,
    })),
  )
  await db.insert(chapters).values(
    [1, 2, 3].map((n) => ({
      ...ROW,
      id: `chap_${n}`,
      sequenceNumber: n,
      title: `Chapter ${n}`,
      summary: 'What happened.',
      theme: 'tide',
      startEntryId: `e_ch${n}`,
      endEntryId: `e_ch${n}`,
      tokenCount: 1,
      closedAt: 1,
    })),
  )
  await db.insert(entities).values(
    [
      ['char_pov', 'Mira'],
      ['char_pov2', 'Halvard'],
      ['char_gone', 'Tam'],
      ['char_near', 'Odo'],
    ].map(([id, name]) => ({
      ...ROW,
      id,
      kind: 'character' as const,
      name,
      status: 'active' as const,
      injectionMode: 'auto' as const,
    })),
  )
  await db.insert(happenings).values([
    { ...ROW, id: 'hap_old', title: 'The archive sealed', occurredAtEntryId: 'e_ch1' },
    { ...ROW, id: 'hap_open', title: 'The tide came early', occurredAtEntryId: 'e_open' },
    { ...ROW, id: 'hap_shared', title: 'The ledger traded', occurredAtEntryId: 'e_ch2' },
    {
      ...ROW,
      id: 'hap_common',
      title: 'The bridge fell',
      occurredAtEntryId: 'e_ch1',
      commonKnowledge: 1,
    },
  ])
  // hap_shared: Mira's row decays 3 × (1 − 0.9) = 0.3 and Halvard's 1 × (1 − 0) = 1, so Mira's
  // decides. Common knowledge ages by nothing its row says.
  await db.insert(happeningAwareness).values(
    [
      ['haw_1', 'hap_old', 'char_pov', 'e_ch1', 0.3],
      ['haw_2', 'hap_open', 'char_pov', 'e_open', 0],
      ['haw_3', 'hap_shared', 'char_pov', 'e_ch1', 0.9],
      ['haw_4', 'hap_shared', 'char_pov2', 'e_ch3', 0],
      ['haw_5', 'hap_common', 'char_pov', 'e_ch1', 0.9],
    ].map(([id, happeningId, characterId, learnedAtEntryId, decayResistance]) => ({
      id: id as string,
      branchId: BRANCH,
      happeningId: happeningId as string,
      characterId: characterId as string,
      learnedAtEntryId: learnedAtEntryId as string,
      decayResistance: decayResistance as number,
      source: 'saw it',
    })),
  )
  await db.insert(threads).values([
    {
      ...ROW,
      id: 'th_done',
      title: 'The drowned rolls',
      status: 'resolved' as const,
      injectionMode: 'auto' as const,
      resolvedAtEntryId: 'e_ch2',
    },
    {
      ...ROW,
      id: 'th_open',
      title: 'The second seal',
      status: 'pending' as const,
      injectionMode: 'auto' as const,
    },
  ])
  if (extension.lore !== undefined && extension.lore.length > 0) {
    await db.insert(lore).values(
      extension.lore.map((row) => ({
        ...ROW,
        id: row.id,
        title: row.title,
        body: row.body,
        keywords: row.keywords ?? [],
        injectionMode: 'auto' as const,
      })),
    )
  }
  return seeded
}

// Source rows from SQLite; the vec0 families and their KNN answered here, the same for every kind's
// query, each row in a direction no other row of its kind holds.
export function stubbedVec(real: QueryAll, extension: StoryExtension = {}): QueryAll {
  const hits = [...HITS, ...(extension.hits ?? [])]
  return async (sql, params) => {
    if (sql.includes('sqlite_master')) return params.map((name) => [name])
    if (sql.includes('MATCH')) return hits.map(([id, x, y], i) => [id, i / 10, blob(x, y)])
    if (sql.includes('_vec_')) return []
    return real(sql, params)
  }
}

async function captureBoth(
  seeded: SeededDb,
  name: string,
  outcome: RetrievalSuccess,
  inputs: RankInputs,
  scanText: string,
  keywordRetrieval: StorySettings['keywordRetrieval'],
): Promise<Pick<SimFixture, 'light' | 'deep'>> {
  const ids = { light: `pc_${name}_light`, deep: `pc_${name}_deep` }
  for (const mode of ['light', 'deep'] as const) {
    const written = await writeProbeCapture(
      { runInTransaction: seeded.runInTransaction },
      captureInput({
        id: ids[mode],
        params: inputs.params,
        settings: { ...settings, retrievalBudgets: { ...inputs.budgets }, keywordRetrieval },
        scanText,
        outcome: successCapture(outcome, mode),
      }),
    )
    // The writer swallows its own failures, and an unwritten capture leaves nothing to decode.
    if (written !== 'written')
      throw new Error(`fixture ${name}: the ${mode} capture was ${written}`)
  }
  const payloadOf = async (id: string): Promise<ProbeCapturePayload> => {
    return decodeCapture(await storedRow(seeded.sqlite, 'br_a', id)).payload
  }
  return { light: await payloadOf(ids.light), deep: await payloadOf(ids.deep) }
}

const GENEROUS_BUDGET = 100_000
const BUDGET_SHARE = 0.5
const DEFAULT_INJECT: InjectOptions = { cascade: false, cascadeMaxDepth: 2 }

const PASS_EXTENSION: StoryExtension = {
  lore: [
    {
      id: 'lo_ledger',
      title: 'The tide ledger',
      body: 'Every high water since the founding is entered in a single hand, and nobody else may write in it.',
      keywords: ['ledger'],
    },
    {
      id: 'lo_rolls',
      title: 'The salt-stained rolls',
      body: 'The oldest rolls were carried to the gallery after the second flood and never catalogued again.',
      keywords: ['rolls'],
    },
    {
      id: 'lo_gallery',
      title: 'The upper gallery',
      body: 'A dry room above the archive where the guild keeps whatever the water has not reached yet.',
    },
  ],
  hits: [
    ['lo_ledger', 1, 0.2],
    ['lo_rolls', 0.9, 0.4],
    ['lo_gallery', 1, 0.6],
    ['chap_1', 1, 0.3],
    ['chap_2', 1, 0.5],
    ['chap_3', 0.8, 0.6],
  ],
}

const SCAN_BOTH_KINDS =
  'Mira and Halvard argue over the ledger while the salt rolls dry by the stove.'
const SCAN_ENTITIES_ONLY = 'Mira and Halvard argue by the stove until the lamps burn low.'

// Q1 and Q3 live in different directions, so a row's sims differ per slot and a weights edit
// moves its blend; Q2 is absent (no scene, location or active thread).
const QUERY_VECTORS = [Float32Array.from([1, 0]), Float32Array.from([0.8, 0.6])]

const lastSeenIn = (entryId: string) =>
  ({ lastSeenAt: { entryId, locationId: null, worldTime: 0 } }) as never

export const STORE_ENTITIES = [
  makeEntity({ id: 'char_gone', kind: 'character', name: 'Tam', state: lastSeenIn('e_ch3') }),
  makeEntity({ id: 'char_near', kind: 'character', name: 'Odo', state: lastSeenIn('e_open') }),
]

const keywordSettings = (
  mode: 'boost' | 'inject',
  options: InjectOptions,
): StorySettings['keywordRetrieval'] => ({
  mode,
  budgetShare: BUDGET_SHARE,
  scanEntries: 1,
  cascade: options.cascade,
  cascadeMaxDepth: options.cascadeMaxDepth,
})

async function runPass(
  seeded: SeededDb,
  keywordRetrieval: StorySettings['keywordRetrieval'],
  budgets: Record<RetrievalType, number>,
  scanText: string,
): Promise<RetrievalSuccess> {
  const outcome = await runRetrieval(
    {
      queryAll: stubbedVec(queryAllOf(seeded.sqlite), PASS_EXTENSION),
      embedTexts: async (texts) => ({
        vectors: texts.map((_, i) => QUERY_VECTORS[i % QUERY_VECTORS.length]),
        dim: 2,
      }),
      embedRows: async () => [],
      loadStaleRows: async () => [],
      revalidateRows: async (rows) => ({ staleRows: rows, freshOps: [] }),
      runInTransaction: seeded.runInTransaction,
    },
    {
      branchId: BRANCH,
      modelId: 'Xenova/all-MiniLM-L6-v2',
      dim: 2,
      budgets,
      query: {
        userAction: 'Mira reads the tide marks.',
        eraName: null,
        piggybackSummary: 'The tide came early and the archive took water.',
      },
      sceneCharacterIds: ['char_pov', 'char_pov2'],
      sceneEntityIds: [],
      currentLocationId: null,
      storeEntities: STORE_ENTITIES,
      recentProse: '',
      scanText,
      keywordRetrieval,
    },
  )
  if (!outcome.ok) throw new Error("the decaying story's pass failed")
  return outcome
}

// The first ranked row always fits, and the dearest row can't follow any seated row, so every type
// seats one row and overflows another whatever order MMR picks.
function tightBudgets(sizing: RetrievalSuccess): Record<RetrievalType, number> {
  return perType((type) => {
    const costs = sizing.bundles[type].traces.flatMap((t) =>
      t.tokensEstimated === null ? [] : [t.tokensEstimated],
    )
    if (costs.length < 2) {
      throw new Error(
        `the ${type} pool keeps ${costs.length} rows; seating one and overflowing one needs two`,
      )
    }
    return Math.max(...costs) + Math.min(...costs) - 1
  })
}

// A cap of the cheapest match's cost seats exactly one row of the kind and cuts every other,
// in either overflow order.
function seatOneBudget(sizing: RetrievalSuccess, kind: 'entity' | 'lore'): number {
  const costs = sizing.keywordInjections
    .filter((i) => i.row.kind === kind)
    .map((i) => i.tokensEstimated)
  if (costs.length < 2) {
    throw new Error(
      `the scan text matches ${costs.length} ${kind} rows; seating one and cutting one needs two`,
    )
  }
  return Math.min(...costs) / BUDGET_SHARE
}

export function passFixture(mode: 'boost'): Promise<SimFixture>
export function passFixture(mode: 'inject', options?: InjectOptions): Promise<SimFixture>
export async function passFixture(
  mode: 'boost' | 'inject',
  options: InjectOptions = DEFAULT_INJECT,
): Promise<SimFixture> {
  const seeded = await seedDecayingStory(PASS_EXTENSION)
  const entityOnly = mode === 'inject' && options.entityOnly === true
  const scanText = entityOnly ? SCAN_ENTITIES_ONLY : SCAN_BOTH_KINDS
  const generous = perType(() => GENEROUS_BUDGET)

  const budgets = tightBudgets(
    await runPass(seeded, keywordSettings('boost', DEFAULT_INJECT), generous, scanText),
  )
  if (mode === 'inject') {
    // Sized with the cascade off: depth one's matches are the ones every variant seats from.
    const sizing = await runPass(
      seeded,
      keywordSettings('inject', DEFAULT_INJECT),
      generous,
      scanText,
    )
    budgets.entities = seatOneBudget(sizing, 'entity')
    if (!entityOnly) budgets.lore = seatOneBudget(sizing, 'lore')
  }

  const keywordRetrieval = keywordSettings(mode, options)
  const outcome = await runPass(seeded, keywordRetrieval, budgets, scanText)
  const inputs: RankInputs = {
    params: RANKER_DEFAULTS,
    budgets,
    querySlots: outcome.queries.slots,
    chapterRanges: (await loadChapterRanges(queryAllOf(seeded.sqlite), BRANCH)).ranges,
    matchedChapterIds: new Set(outcome.bundles.chapters.selected.map((c) => c.id)),
    keywordInjected: {
      entities: outcome.keywordInjections.filter((i) => i.row.kind === 'entity'),
      lore: outcome.keywordInjections.filter((i) => i.row.kind === 'lore'),
    },
  }
  const name =
    mode === 'boost'
      ? 'pass-boost'
      : `pass-inject${options.cascade ? `-cascade-${options.cascadeMaxDepth}` : ''}${entityOnly ? '-entity-only' : ''}`
  return {
    name,
    ...(await captureBoth(seeded, name, outcome, inputs, scanText, keywordRetrieval)),
    pools: perType((type) => outcome.bundles[type].pool),
    inputs,
  }
}

const CRAFTED_BUDGET = 10_000

type RowSpec = {
  id: string
  name: string
  text: string
  sims: readonly number[]
  vector: Float32Array
  chaptersOld?: number
  pinSignal?: number
  keywordHits?: readonly string[]
}

const rowBase = (spec: RowSpec) => ({
  id: spec.id,
  displayName: spec.name,
  renderedText: spec.text,
  sims: spec.sims,
  vector: spec.vector,
  chaptersOld: spec.chaptersOld ?? 0,
  pinSignal: spec.pinSignal ?? 0,
  keywordHits: spec.keywordHits ?? [],
  embeddingStale: false,
})

const happening = (
  spec: RowSpec & { commonKnowledge?: boolean; occurredAtEntryId?: string | null },
): Candidate => ({
  ...rowBase(spec),
  kind: 'happening',
  commonKnowledge: spec.commonKnowledge ?? false,
  occurredAtEntryId: spec.occurredAtEntryId ?? null,
  awarenessIds: [`aw_${spec.id}`],
})

const entity = (
  spec: Omit<RowSpec, 'text'> & { kind: EntityKind; description: string },
): Candidate => {
  const measured = measuredEntity({ ...spec, status: 'active' }, NO_ENTITY_VIEWS)
  return {
    ...rowBase({ ...spec, text: entityRenderedText(measured) }),
    kind: 'entity',
    entity: measured,
  }
}

const loreEntry = (spec: RowSpec): Candidate => ({ ...rowBase(spec), kind: 'lore' })

const thread = (spec: RowSpec & { status: ThreadStatus }): Candidate => ({
  ...rowBase(spec),
  kind: 'thread',
  status: spec.status,
})

const chapter = (spec: RowSpec & { chapterNumber: number }): Candidate => ({
  ...rowBase(spec),
  kind: 'chapter',
  chapterNumber: spec.chapterNumber,
})

export const PROSE = [
  'The lantern guild sealed the drowned archive the night the tide came in early.',
  'Mira counted the tide marks twice before she trusted the number she had written.',
  'A courier reached the west gate at dusk carrying nothing but an empty seal case.',
  'The bridge fell on the third night of the siege and took the gatehouse with it.',
  'Halvard traded the ledger for passage and never said what the ledger had held.',
  'Salt water reached the second shelf, so the older rolls were moved to the gallery.',
  'Two apprentices swore the archive door had been bolted from the inside all morning.',
  'The guild reads the tide before it reads anything else, and it always has.',
]

// Costs more than the saturated budget on its own: candidate_too_large beside over_budget.
export const LONG_PROSE = [
  'The inventory of the drowned archive runs to four hundred rolls, of which the',
  'guild admits to sixty, and the rest are entered under a name nobody at the',
  'waterline will say aloud. Mira read the whole of it once, in a single night,',
  'and afterwards she stopped signing the tide book with her own hand. The gallery',
  'was flooded again by spring, which the guild recorded as weather.',
].join(' ')

// One dominant axis per row over small non-negative off-axis components: MMR's diversity term
// varies per round, and no pairwise cosine is negative.
const OFF_AXIS = [0.05, 0.12, 0.2, 0.08, 0.15, 0.1, 0.18, 0.06]
export const SPREAD = OFF_AXIS.map((_, i) =>
  unit(...OFF_AXIS.map((__, j) => (i === j ? 1 : OFF_AXIS[(i * 3 + j) % OFF_AXIS.length]))),
)

const SPREAD_HAPPENINGS: readonly Candidate[] = [
  happening({
    id: 'hp_0',
    name: 'Happening 0',
    text: PROSE[0],
    sims: [0.88, 0.83, 0.79],
    vector: SPREAD[0],
    keywordHits: ['tide'],
  }),
  happening({
    id: 'hp_1',
    name: 'Happening 1',
    text: PROSE[1],
    sims: [0.81, 0.76, 0.71],
    vector: SPREAD[1],
    chaptersOld: 2,
    pinSignal: 0.35,
  }),
  happening({
    id: 'hp_2',
    name: 'Happening 2',
    text: PROSE[2],
    sims: [0.74, 0.69, 0.66],
    vector: SPREAD[2],
    chaptersOld: 4,
    keywordHits: ['gate'],
    commonKnowledge: true,
  }),
  happening({
    id: 'hp_3',
    name: 'Happening 3',
    text: PROSE[3],
    sims: [0.71, 0.64, 0.61],
    vector: SPREAD[3],
    chaptersOld: 3,
    pinSignal: 0.55,
  }),
  happening({
    id: 'hp_4',
    name: 'Happening 4',
    text: LONG_PROSE,
    sims: [0.68, 0.62, 0.57],
    vector: SPREAD[4],
    chaptersOld: 5,
    pinSignal: 0.15,
    keywordHits: ['seal'],
  }),
  happening({
    id: 'hp_5',
    name: 'Happening 5',
    text: PROSE[5],
    sims: [0.64, 0.59, 0.54],
    vector: SPREAD[5],
    chaptersOld: 6,
    commonKnowledge: true,
  }),
  happening({
    id: 'hp_6',
    name: 'Happening 6',
    text: PROSE[6],
    sims: [0.61, 0.55, 0.51],
    vector: SPREAD[6],
    chaptersOld: 1,
    pinSignal: 0.25,
  }),
  happening({
    id: 'hp_7',
    name: 'Happening 7',
    text: PROSE[7],
    sims: [0.62, 0.56, 0.51],
    vector: SPREAD[7],
    chaptersOld: 7,
    pinSignal: 0.05,
    keywordHits: ['ledger'],
  }),
]

// tw_bypassed tops the pool on its bypass ceiling yet ranks under the floor, so it seats and
// arms the latch at rank 0; tw_rebound, opposite it, gains MMR from the negative cosine and lands
// above the floor, dropped. Held out of rank order, so a walk in pool order diverges too.
const TWO_TRAP: readonly Candidate[] = [
  happening({
    id: 'tw_rebound',
    name: 'The rebound',
    text: PROSE[1],
    sims: [0.08, 0.06, 0.05],
    vector: unit(-1, 0, 0, 0),
    chaptersOld: 1,
  }),
  happening({
    id: 'tw_tail_b',
    name: 'The second tail',
    text: PROSE[3],
    sims: [0.05, 0.04, 0.03],
    vector: unit(0, 0, 1, 0),
    chaptersOld: 3,
  }),
  happening({
    id: 'tw_bypassed',
    name: 'The bypassed',
    text: PROSE[0],
    sims: [0.96, 0.91, 0.86],
    vector: unit(1, 0, 0, 0),
    chaptersOld: 45,
  }),
  happening({
    id: 'tw_tail_a',
    name: 'The first tail',
    text: PROSE[2],
    sims: [0.07, 0.05, 0.04],
    vector: unit(0, 1, 0, 0),
  }),
]

// No row blends up to tauRevive, so the threshold decides every one, and the last of each kind falls
// under it. The emitted slot, fourth, ranks the rows against the fixed three.
const UNBYPASSED_ENTITIES: readonly Candidate[] = [
  entity({
    id: 'en_warden',
    kind: 'character',
    name: 'Warden Ilse',
    description: 'She keeps the only key to the lower gate.',
    sims: [0.78, 0.74, 0.7, 0.35],
    vector: SPREAD[0],
  }),
  entity({
    id: 'en_skiff',
    kind: 'item',
    name: 'The tarred skiff',
    description: 'Small enough to pass under the bridge at high water.',
    sims: [0.55, 0.5, 0.48, 0.8],
    vector: SPREAD[1],
    chaptersOld: 6,
  }),
  entity({
    id: 'en_guild',
    kind: 'faction',
    name: 'The lantern guild',
    description: 'Its members read the tide before they read anything else.',
    sims: [0.5, 0.46, 0.42, 0.4],
    vector: SPREAD[2],
    chaptersOld: 2,
    keywordHits: ['guild'],
  }),
  entity({
    id: 'en_mole',
    kind: 'location',
    name: 'The broken mole',
    description: 'Nobody has moored there since the siege.',
    sims: [0.3, 0.26, 0.22, 0.1],
    vector: SPREAD[3],
    chaptersOld: 12,
  }),
]

const UNBYPASSED_LORE: readonly Candidate[] = [
  loreEntry({
    id: 'lo_tide',
    name: 'The tide book',
    text: PROSE[1],
    sims: [0.76, 0.72, 0.68, 0.3],
    vector: SPREAD[4],
  }),
  loreEntry({
    id: 'lo_seal',
    name: 'The empty seals',
    text: PROSE[2],
    sims: [0.52, 0.5, 0.46, 0.82],
    vector: SPREAD[5],
    keywordHits: ['seal'],
  }),
  loreEntry({
    id: 'lo_gallery',
    name: 'The upper gallery',
    text: PROSE[5],
    sims: [0.48, 0.44, 0.4, 0.42],
    vector: SPREAD[6],
    pinSignal: 0.6,
  }),
  loreEntry({
    id: 'lo_bolt',
    name: 'The bolted door',
    text: PROSE[6],
    sims: [0.28, 0.25, 0.2, 0.12],
    vector: SPREAD[7],
  }),
]

const loreSeat = (
  spec: Pick<RowSpec, 'id' | 'name' | 'text'> & { term: string; priority: number },
): KeywordInjection => ({
  row: { kind: 'lore', id: spec.id, displayName: spec.name, renderedText: spec.text },
  terms: [spec.term],
  priority: spec.priority,
  tokensEstimated: tokenCost(spec.text, 'lore', { params: RANKER_DEFAULTS, countTokens }),
  seated: true,
})

// Highest priority first, as the pre-pass seats them.
const LORE_SEATS: readonly KeywordInjection[] = [
  loreSeat({
    id: 'lo_seat_toll',
    name: 'The river toll',
    text: PROSE[7],
    term: 'toll',
    priority: 80,
  }),
  loreSeat({
    id: 'lo_seat_ledger',
    name: 'The second ledger',
    text: `${PROSE[4]} ${PROSE[3]}`,
    term: 'ledger',
    priority: 20,
  }),
]

// The first ranked row outprices both seats together, so they fit under the pre-pass's cap.
const LORE_UNDER_SEATS: readonly Candidate[] = [
  loreEntry({
    id: 'lo_inventory',
    name: 'The inventory',
    text: LONG_PROSE,
    sims: [0.8, 0.76, 0.7],
    vector: SPREAD[0],
  }),
  loreEntry({
    id: 'lo_marks',
    name: 'The tide marks',
    text: PROSE[1],
    sims: [0.62, 0.6, 0.55],
    vector: SPREAD[1],
  }),
  loreEntry({
    id: 'lo_courier',
    name: "The courier's case",
    text: PROSE[2],
    sims: [0.5, 0.48, 0.44],
    vector: SPREAD[2],
  }),
]

const BOOST_RANGES: ReadonlyMap<string, ReadonlySet<string>> = new Map([
  ['ch_1', new Set(['e_1'])],
  ['ch_2', new Set(['e_2'])],
  ['ch_3', new Set(['e_3'])],
])

const BOOST_CHAPTERS: readonly Candidate[] = [
  chapter({
    id: 'ch_1',
    chapterNumber: 1,
    name: 'The flood',
    text: 'The flood\nThe archive took water through the lower gate, and the guild carried the rolls upstairs by lamplight.\nloss',
    sims: [0.8, 0.8, 0.8],
    vector: unit(1, 0, 0, 0),
  }),
  chapter({
    id: 'ch_2',
    chapterNumber: 2,
    name: 'The ledger',
    text: 'The ledger\nMira found the second ledger behind the shelving and read it aloud to the whole guild.\ndiscovery',
    sims: [0.6, 0.6, 0.6],
    vector: unit(0, 1, 0, 0),
  }),
  chapter({
    id: 'ch_3',
    chapterNumber: 3,
    name: 'The siege',
    text: 'The siege\nThe bridge fell on the third night, and the gatehouse went into the river with it.\nwar',
    sims: [0.4, 0.4, 0.4],
    vector: unit(0, 0, 1, 0),
  }),
]

const BOOST_HAPPENINGS: readonly Candidate[] = [
  happening({
    id: 'hb_1',
    name: 'The lower gate gave way',
    text: PROSE[5],
    sims: [0.7, 0.65, 0.6],
    vector: unit(1, 0, 0, 0),
    chaptersOld: 1,
    occurredAtEntryId: 'e_1',
  }),
  happening({
    id: 'hb_2',
    name: 'The second ledger found',
    text: PROSE[4],
    sims: [0.62, 0.58, 0.55],
    vector: unit(0, 1, 0, 0),
    chaptersOld: 2,
    occurredAtEntryId: 'e_2',
  }),
  happening({
    id: 'hb_3',
    name: 'The bridge fell',
    text: PROSE[3],
    sims: [0.75, 0.7, 0.66],
    vector: unit(0, 0, 1, 0),
    chaptersOld: 1,
    occurredAtEntryId: 'e_3',
  }),
  happening({
    id: 'hb_4',
    name: 'The courier arrived',
    text: PROSE[2],
    sims: [0.55, 0.5, 0.48],
    vector: unit(0, 0, 0, 1),
  }),
]

const BOOST_THREADS: readonly Candidate[] = [
  thread({
    id: 'th_seal',
    status: 'pending',
    name: 'The empty seal case',
    text: 'The empty seal case (pending)\nNobody has said who emptied it before the courier left.',
    sims: [0.7, 0.6, 0.5],
    vector: unit(1, 0, 0, 0),
    chaptersOld: 1,
  }),
  thread({
    id: 'th_door',
    status: 'resolved',
    name: 'The bolted door',
    text: 'The bolted door (resolved)\nThe apprentices were right about the bolt after all.',
    sims: [0.5, 0.45, 0.4],
    vector: unit(0, 1, 0, 0),
    chaptersOld: 3,
  }),
]

// An absent query scores no row, so a pool whose third sims are numbers needs a summary.
const PIGGYBACK_SUMMARY = 'The tide came early and the archive took water.'
const CRAFTED_STACK = queryStack({ piggybackSummary: PIGGYBACK_SUMMARY })
const FOUR_SLOT_STACK = queryStack({
  piggybackSummary: PIGGYBACK_SUMMARY,
  emittedQueries: ['Who carries the second ledger now?'],
})

async function craftedFixture(
  name: string,
  pools: Partial<Record<RetrievalType, readonly Candidate[]>>,
  options: {
    params?: RankerParams
    budgets?: Partial<Record<RetrievalType, number>>
    chapterRanges?: ReadonlyMap<string, ReadonlySet<string>>
    stack?: QueryStack
    loreInjections?: readonly KeywordInjection[]
  } = {},
): Promise<SimFixture> {
  const stack = options.stack ?? CRAFTED_STACK
  const params = options.params ?? RANKER_DEFAULTS
  const chapterRanges = options.chapterRanges ?? new Map<string, ReadonlySet<string>>()
  const budgets = perType((type) => options.budgets?.[type] ?? CRAFTED_BUDGET)
  const { loreInjections = [] } = options
  const keywordInjected = { lore: loreInjections }
  // rankAll, so every type is ranked and budgeted as a pass ranks it, empty pools included.
  const bundles = rankAll({
    pools: perType((type) => pools[type] ?? []),
    budgets,
    params,
    querySlots: stack.slots,
    chapterRanges,
    keywordInjected,
    countTokens,
  })
  const inputs: RankInputs = {
    params,
    budgets,
    querySlots: stack.slots,
    chapterRanges,
    matchedChapterIds: new Set(bundles.chapters.selected.map((c) => c.id)),
    keywordInjected,
  }
  const outcome = retrievalSuccess({ bundles, queries: stack, keywordInjections: loreInjections })
  const keywordRetrieval =
    loreInjections.length > 0
      ? keywordSettings('inject', DEFAULT_INJECT)
      : settings.keywordRetrieval
  return {
    name,
    ...(await captureBoth(await seededDb(), name, outcome, inputs, '', keywordRetrieval)),
    pools: perType((type) => bundles[type].pool),
    inputs,
  }
}

const costsByRank = (type: RetrievalType, pool: readonly Candidate[]): number[] =>
  rankPerType(pool, type, CRAFTED_BUDGET, {
    params: RANKER_DEFAULTS,
    querySlots: CRAFTED_STACK.slots,
    chapterRanges: BOOST_RANGES,
    countTokens,
  }).traces.map((t) => t.tokensEstimated ?? 0)

const total = (costs: readonly number[]): number => costs.reduce((sum, cost) => sum + cost, 0)

/** Two lore rows seated by keyword, on a budget of both and the first ranked row, to the token. */
export async function twoSeatFixture(): Promise<SimFixture> {
  const seats = LORE_SEATS.map((i) => i.tokensEstimated)
  const [first] = costsByRank('lore', LORE_UNDER_SEATS)
  return craftedFixture(
    'two-seats',
    { lore: LORE_UNDER_SEATS },
    { budgets: { lore: total(seats) + first }, loreInjections: LORE_SEATS },
  )
}

export async function craftedFixtures(): Promise<SimFixture[]> {
  return Promise.all([
    craftedFixture(
      'pre-filtered',
      // Chapters and threads stay under the cut, so an edit can promote a happenings row alone.
      { happenings: SPREAD_HAPPENINGS, chapters: BOOST_CHAPTERS, threads: BOOST_THREADS },
      { params: { ...RANKER_DEFAULTS, preFilterTopN: 4 } },
    ),
    craftedFixture('saturated', { happenings: SPREAD_HAPPENINGS }, { budgets: { happenings: 60 } }),
    craftedFixture('two-trap', { happenings: TWO_TRAP }),
    craftedFixture(
      'unbypassed',
      { entities: UNBYPASSED_ENTITIES, lore: UNBYPASSED_LORE },
      { stack: FOUR_SLOT_STACK },
    ),
    twoSeatFixture(),
  ])
}

// A token short of every chapter: the last one ranked overflows, and one more token seats it.
const shortOfAll = (chapters: readonly Candidate[]): number =>
  total(costsByRank('chapters', chapters)) - 1

export async function chapterBoostFixture(): Promise<SimFixture> {
  return craftedFixture(
    'chapter-boost',
    { chapters: BOOST_CHAPTERS, happenings: BOOST_HAPPENINGS, threads: BOOST_THREADS },
    { budgets: { chapters: shortOfAll(BOOST_CHAPTERS) }, chapterRanges: BOOST_RANGES },
  )
}

/** Keyword hits under a kwBoost of 0, which leaves no score that tells a hit from a miss. */
export async function kwOffFixture(): Promise<SimFixture> {
  return craftedFixture(
    'kw-off',
    { happenings: SPREAD_HAPPENINGS },
    { params: { ...RANKER_DEFAULTS, kwBoost: 0 } },
  )
}

/** The boost chapters on a budget of 0: none is seated, so no happening is boosted. */
export async function chapterlessFixture(): Promise<SimFixture> {
  return craftedFixture(
    'chapterless',
    { chapters: BOOST_CHAPTERS, happenings: BOOST_HAPPENINGS },
    { budgets: { chapters: 0 }, chapterRanges: BOOST_RANGES },
  )
}

const ORDER_SIMS = [
  [0.9, 0.5, 0.5],
  [0.5, 0.75, 0.7],
  [0.4, 0.6, 0.6],
]

/**
 * The boost chapters with the third cheaper than the second, so one budget seats it in the
 * second's place, and with sims a weights edit can reorder.
 */
export async function chapterOrderFixture(): Promise<SimFixture> {
  const chapters = BOOST_CHAPTERS.map((row, i) => ({
    ...row,
    sims: ORDER_SIMS[i],
    renderedText: i === 2 ? 'The siege\nThe bridge fell.\nwar' : row.renderedText,
  }))
  return craftedFixture(
    'chapter-order',
    { chapters, happenings: BOOST_HAPPENINGS },
    { budgets: { chapters: shortOfAll(chapters) }, chapterRanges: BOOST_RANGES },
  )
}

const TAIL_CHAPTER_PROSE = [
  'The guild closed the first flood ledger with one line in red ink and no signature.',
  'Mira learned the second tide table by heart before the archive doors were sealed.',
  'The third night of the siege took the bridge and the gatehouse into the river.',
  'Halvard bought passage south with a ledger he would never describe to anyone.',
  'The tide rose past the second shelf, and the older rolls went up to the gallery.',
]

const TAIL_HAPPENING_PROSE = [
  'Mira copied the red line from the flood ledger into her own notebook that night.',
  'A courier left the west gate at dawn with an empty seal case and no escort.',
]

// Three equal sims per row, so each chapter blends to its own value under any weights.
const TAIL_CHAPTER_SIMS = [0.8, 0.75, 0.7, 0.62, 0.55]

const tailVector = (axis: number): Float32Array =>
  unit(...Array.from({ length: 5 }, (_, j) => (j === axis ? 1 : 0.1 + 0.04 * ((axis + j) % 5))))

const tailChapter = (i: number): Candidate =>
  chapter({
    id: `chap_tail_${i}`,
    chapterNumber: i + 1,
    name: `Chapter ${i + 1}`,
    text: TAIL_CHAPTER_PROSE[i],
    sims: [TAIL_CHAPTER_SIMS[i], TAIL_CHAPTER_SIMS[i], TAIL_CHAPTER_SIMS[i]],
    vector: tailVector(i),
    // The weakest chapter alone has a hit: fourth of five at the default kwBoost, so cut by a top-3
    // pre-filter, and first of five once kwBoost passes 0.25.
    keywordHits: i === 4 ? ['tide'] : [],
  })

const tailHappening = (i: number, occurredAtEntryId: string | null): Candidate =>
  happening({
    id: `hap_tail_${i}`,
    name: `Happening ${i + 1}`,
    text: TAIL_HAPPENING_PROSE[i],
    sims: [0.7 - 0.1 * i, 0.68 - 0.1 * i, 0.66 - 0.1 * i],
    vector: tailVector(i),
    occurredAtEntryId,
  })

/**
 * Five chapters cut at the top three, the tail holding a row a kwBoost edit lifts; happenings
 * ranked with the chapters' selection.
 */
export async function chapterTailFixture(): Promise<SimFixture> {
  const chapters = [0, 1, 2, 3, 4].map(tailChapter)
  return craftedFixture(
    'chapter-tail',
    {
      chapters,
      // Two rows, under the top-3 cut, so no happenings row can be promoted; the first lies in the
      // top chapter's range and is boosted.
      happenings: [tailHappening(0, 'e_tail_0'), tailHappening(1, null)],
    },
    {
      params: { ...RANKER_DEFAULTS, preFilterTopN: 3 },
      chapterRanges: new Map(chapters.map((c, i) => [c.id, new Set([`e_tail_${i}`])])),
    },
  )
}

const LIFT_TEXT = 'The guild wrote it down and nobody asked again.'
const axis = (at: number): Float32Array =>
  unit(...Array.from({ length: 6 }, (_, i) => (i === at ? 1 : 0)))
const flat = (similarity: number): number[] => [similarity, similarity, similarity]

// No two share an axis, so each row's diversity score is its score times lambdaDiv.
const LIFT_ROWS: readonly Omit<RowSpec, 'id' | 'text'>[] = [
  { name: 'top', sims: flat(0.8), vector: axis(0) },
  { name: 'mid', sims: flat(0.6), vector: axis(1) },
  // The last row kept, under the minimum.
  { name: 'edge', sims: flat(0.17), vector: axis(2) },
  { name: 'hit', sims: flat(0.06), vector: axis(3), keywordHits: ['tide'] },
  { name: 'hit_low', sims: flat(0.045), vector: axis(4), keywordHits: ['tide'] },
]

/**
 * Happenings and chapters cut at the top three, whose cut rows an edit can lift to either side of
 * the minimum: two by their keyword hit, and in happenings an old bypassed one by its decay.
 */
export async function liftFixture(): Promise<SimFixture> {
  return craftedFixture(
    'lift',
    {
      happenings: [
        ...LIFT_ROWS.map((row, i) =>
          happening({
            ...row,
            id: `hap_${row.name}`,
            text: LIFT_TEXT,
            occurredAtEntryId: i === 0 ? 'e_lift' : null,
          }),
        ),
        happening({
          id: 'hap_old',
          name: 'old',
          text: LIFT_TEXT,
          sims: flat(0.9),
          vector: axis(5),
          chaptersOld: 28,
        }),
      ],
      chapters: LIFT_ROWS.map((row, i) =>
        chapter({ ...row, id: `chap_${row.name}`, text: LIFT_TEXT, chapterNumber: i + 1 }),
      ),
      threads: BOOST_THREADS,
    },
    {
      params: { ...RANKER_DEFAULTS, preFilterTopN: 3 },
      chapterRanges: new Map([['chap_top', new Set(['e_lift'])]]),
    },
  )
}

/**
 * Happenings cut at the top two, the first under the minimum and exempt. The cut row opposes it, so
 * once lifted it scores over the minimum behind the latch.
 */
export async function latchFixture(): Promise<SimFixture> {
  const opposed = axis(0).map((x) => -x)
  return craftedFixture(
    'latch',
    {
      happenings: [
        happening({
          id: 'hap_arming',
          name: 'arming',
          text: LIFT_TEXT,
          sims: flat(0.9),
          vector: axis(0),
          chaptersOld: 22,
        }),
        happening({
          id: 'hap_pushed',
          name: 'pushed',
          text: LIFT_TEXT,
          sims: flat(0.17),
          vector: axis(1),
        }),
        happening({
          id: 'hap_behind',
          name: 'behind',
          text: LIFT_TEXT,
          sims: flat(0.06),
          vector: opposed,
          keywordHits: ['tide'],
        }),
      ],
    },
    { params: { ...RANKER_DEFAULTS, preFilterTopN: 2 } },
  )
}

// Adjacent rows overlap, so a lambdaDiv edit moves what diversity takes off each.
const overlapping = (at: number): Float32Array =>
  unit(...Array.from({ length: 12 }, (_, i) => (i === at ? 1 : i === (at + 1) % 12 ? 0.4 : 0)))

const KEPT = [
  { id: 'kept_top', sims: [0.8, 0.8, 0.8, 0.8] },
  { id: 'kept_mid', sims: [0.6, 0.6, 0.6, 0.6] },
  { id: 'kept_edge', sims: [0.3, 0.3, 0.3, 0.3] },
]
// Each scores under `kept_edge` as captured, and over it once the value it is named for is edited.
const BY_QUERY = [
  { id: 'by_action', sims: [0.6, 0, 0, 0] },
  { id: 'by_digest', sims: [0, 0.6, 0, 0] },
  { id: 'by_summary', sims: [0, 0, 0.6, 0] },
  { id: 'by_direct', sims: [0, 0, 0, 0.6] },
]
const BY_HIT = { id: 'by_hit', sims: [0.1, 0.1, 0.1, 0.1], keywordHits: ['tide'] }
// Past the bypass, so tauRevive lifts it as its decay does.
const byAge = (chaptersOld: number) => ({ id: 'by_age', sims: [0.9, 0.9, 0.9, 0.9], chaptersOld })
const BY_PIN = { id: 'by_pin', sims: [0.2, 0.2, 0.2, 0.2], pinSignal: 1 }
const BY_CHAPTER = {
  id: 'by_chapter',
  sims: [0.22, 0.22, 0.22, 0.22],
  occurredAtEntryId: 'e_boost',
}

type TailSpec = {
  id: string
  sims: number[]
  keywordHits?: string[]
  chaptersOld?: number
  pinSignal?: number
  occurredAtEntryId?: string
}

const tailsOf = (
  prefix: string,
  specs: readonly TailSpec[],
  build: (row: RowSpec & { occurredAtEntryId?: string }, i: number) => Candidate,
): Candidate[] =>
  specs.map((spec, i) =>
    build(
      {
        ...spec,
        id: `${prefix}_${spec.id}`,
        name: `${prefix} ${spec.id}`,
        text: PROSE[i % PROSE.length],
        vector: overlapping(i),
      },
      i,
    ),
  )

/**
 * All five pools cut at the top three, the tails holding a row for each value an edit can lift one
 * by. The top chapter's range holds a happening.
 */
export async function tailsFixture(): Promise<SimFixture> {
  const common = [...KEPT, ...BY_QUERY]
  return craftedFixture(
    'tails',
    {
      entities: tailsOf('en', [...common, BY_HIT, byAge(100)], (row) =>
        entity({ ...row, kind: 'character', description: row.text }),
      ),
      lore: tailsOf('lo', [...common, BY_HIT, BY_PIN], loreEntry),
      happenings: tailsOf('hp', [...common, BY_HIT, byAge(100), BY_CHAPTER], happening),
      threads: tailsOf('th', [...common, byAge(100)], (row) =>
        thread({ ...row, status: 'pending' }),
      ),
      chapters: tailsOf('ch', [...common, BY_HIT], (row, i) =>
        chapter({ ...row, chapterNumber: i + 1 }),
      ),
    },
    {
      params: { ...RANKER_DEFAULTS, preFilterTopN: 3 },
      chapterRanges: new Map([['ch_kept_top', new Set(['e_boost'])]]),
      stack: FOUR_SLOT_STACK,
    },
  )
}

export async function allFixtures(): Promise<SimFixture[]> {
  const [boost, inject, crafted, chapterBoost] = await Promise.all([
    passFixture('boost'),
    passFixture('inject'),
    craftedFixtures(),
    chapterBoostFixture(),
  ])
  return [boost, inject, ...crafted, chapterBoost]
}

export function fixtureNamed(fixtures: readonly SimFixture[], name: string): SimFixture {
  const fixture = fixtures.find((f) => f.name === name)
  if (fixture === undefined) throw new Error(`no fixture named ${name}`)
  return fixture
}

/** rankPerType over the fixture's pool for one type, with an edited budget and/or params. */
export function oracleRank(
  fixture: SimFixture,
  type: RetrievalType,
  edit: { budget?: number; params?: RankerParams } = {},
): RankedType {
  const { inputs } = fixture
  return rankPerType(fixture.pools[type], type, edit.budget ?? inputs.budgets[type], {
    params: edit.params ?? inputs.params,
    querySlots: inputs.querySlots,
    chapterRanges: inputs.chapterRanges,
    countTokens,
    keywordInjected: inputs.keywordInjected[type] ?? [],
    // As rankAll ranks them: only happenings read the chapters that won budget.
    ...(type === 'happenings' ? { matchedChapterIds: inputs.matchedChapterIds } : {}),
  })
}
