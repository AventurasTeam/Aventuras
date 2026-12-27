import { STORY_SETTINGS_DEFAULTS, type ProbeCapturePayload } from '@/lib/db'
import {
  buildCapturePayload,
  buildCaptureSummary,
  compressPayload,
  type CapturePayloadInput,
} from '@/lib/probe'
import {
  buildQueryStack,
  buildStructuralFloor,
  countTokens,
  entityRenderedText,
  loreRenderedText,
  measuredEntity,
  RANKER_DEFAULTS,
  rankAll,
  tokenCost,
  type Candidate,
  type EntityRow,
  type KeywordInjection,
  type RankAllInput,
  type RetrievalSuccess,
  type StructuralFloor,
  type ThreadRow,
} from '@/lib/retrieval'

const ACTION = 'Aria reaches for the locked drawer, hesitates, and looks up at Kael.'
const LAST_REPLY = 'Kael closes the study door behind them and says nothing about the letter.'
const LAST_SUMMARY = 'Aria found the diary open to page seven and hid it from Kael.'

const { retrievalBudgets, fullChapterInBuffer, partialChapterBuffer, protectedBuffer } =
  STORY_SETTINGS_DEFAULTS

const SCENE: readonly EntityRow[] = [
  {
    id: 'ent_aria',
    kind: 'character',
    status: 'active',
    injectionMode: 'auto',
    name: 'Aria',
    description: 'A cartographer who came back for the letter.',
  },
  {
    id: 'ent_kael',
    kind: 'character',
    status: 'active',
    injectionMode: 'auto',
    name: 'Kael',
    description: 'He has known where the key is since the funeral.',
  },
  {
    id: 'ent_study',
    kind: 'location',
    status: 'active',
    injectionMode: 'auto',
    name: 'The study',
    description: 'Shelves to the ceiling, one desk, one locked drawer.',
  },
]

const LOCKED_LETTER: ThreadRow = {
  id: 'thr_letter',
  status: 'active',
  injectionMode: 'auto',
  title: 'The locked letter',
  description: 'What the letter says, and who locked it away.',
}

const LINDE: EntityRow = {
  id: 'ent_linde',
  kind: 'character',
  status: 'active',
  injectionMode: 'auto',
  name: 'Linde',
  description: 'She keeps the archive and owes Kael a debt she never names.',
}

const ELDRIN: EntityRow = {
  id: 'ent_eldrin',
  kind: 'faction',
  status: 'active',
  injectionMode: 'auto',
  name: 'House Eldrin',
  description: 'It holds the valley, the archive and every seal in this study.',
}

/** One similarity per query. The vectors are unit length and apart, so MMR takes nothing off. */
const HIT = { sims: [0.72, 0.68, 0.7], vector: Float32Array.of(1, 0) }
/** Under the score threshold, so the budget fill drops it. */
const MISS = { sims: [0.1, 0.08, 0.06], vector: Float32Array.of(0, 1) }

const PLAIN = { chaptersOld: 1, pinSignal: 0, keywordHits: [], embeddingStale: false }

function entityCandidate(row: EntityRow, { views }: StructuralFloor, match: typeof HIT): Candidate {
  const entity = measuredEntity(row, views)
  return {
    ...PLAIN,
    ...match,
    kind: 'entity',
    id: row.id,
    displayName: row.name,
    renderedText: entityRenderedText(entity),
    entity,
  }
}

// Two rows a type: the ranker seats the first and drops the second.
const poolsFor = (floor: StructuralFloor): RankAllInput['pools'] => ({
  entities: [entityCandidate(LINDE, floor, HIT), entityCandidate(ELDRIN, floor, MISS)],
  lore: [
    {
      ...PLAIN,
      ...HIT,
      kind: 'lore',
      id: 'lore_succession',
      displayName: 'House Eldrin succession',
      renderedText: 'House Eldrin succession\nThe seal passes on when the old lord dies.',
      pinSignal: 0.4,
    },
    {
      ...PLAIN,
      ...MISS,
      kind: 'lore',
      id: 'lore_tides',
      displayName: 'The tide ledgers',
      renderedText: 'The tide ledgers\nThe harbour keeps them, never the study.',
    },
  ],
  happenings: [
    {
      ...PLAIN,
      ...HIT,
      kind: 'happening',
      id: 'hap_vow',
      displayName: "Linde's vow",
      renderedText: "Linde's vow\nShe swore she had burned the letter.\nKnown to: Aria",
      commonKnowledge: false,
      occurredAtEntryId: 'entry_31',
      awarenessIds: ['aware_vow'],
    },
    {
      ...PLAIN,
      ...MISS,
      kind: 'happening',
      id: 'hap_flood',
      displayName: 'The spring flood',
      renderedText: 'The spring flood\nThe lower town lost its bridge.\nCommon knowledge',
      commonKnowledge: true,
      occurredAtEntryId: null,
      awarenessIds: [],
    },
  ],
  threads: [
    {
      ...PLAIN,
      ...HIT,
      kind: 'thread',
      id: 'thr_sender',
      displayName: 'Who sent the letter',
      renderedText: 'Who sent the letter (pending)\nNobody has said.',
      status: 'pending',
    },
    {
      ...PLAIN,
      ...MISS,
      kind: 'thread',
      id: 'thr_toll',
      displayName: 'The bridge toll',
      renderedText: 'The bridge toll (resolved)\nPaid in full, twice.',
      status: 'resolved',
    },
  ],
  chapters: [
    {
      ...PLAIN,
      ...HIT,
      kind: 'chapter',
      id: 'ch_2',
      displayName: 'The drowned archive',
      renderedText: 'The drowned archive\nAria takes the one ledger the tide left dry.',
      chapterNumber: 2,
    },
    {
      ...PLAIN,
      ...MISS,
      kind: 'chapter',
      id: 'ch_1',
      displayName: 'Low water',
      renderedText: 'Low water\nAria lands at the harbour before dawn.',
      chapterNumber: 1,
    },
  ],
})

function drawerMatch(): KeywordInjection {
  const title = 'The drawer’s maker'
  const renderedText = loreRenderedText({ title, body: 'He never made a lock with one key.' })
  return {
    row: { kind: 'lore', id: 'lore_drawer', displayName: title, renderedText },
    terms: ['drawer'],
    priority: 60,
    tokensEstimated: tokenCost(renderedText, 'lore', { params: RANKER_DEFAULTS, countTokens }),
    seated: true,
  }
}

function retrieved(): RetrievalSuccess {
  const floor = buildStructuralFloor({
    entities: SCENE,
    // None stored: each row reads its kind's empty state.
    storeEntities: [],
    lore: [],
    threads: [LOCKED_LETTER],
    sceneEntityIds: ['ent_aria', 'ent_kael'],
    currentLocationId: 'ent_study',
    disabledPlaceIds: new Set(),
  })
  const queries = buildQueryStack({
    userAction: ACTION,
    sceneEntityNames: floor.sceneEntities.map((entity) => entity.name),
    currentLocationName: floor.currentLocation?.name ?? null,
    activeThreadTitles: floor.activeThreads.map((thread) => thread.title),
    eraName: null,
    piggybackSummary: LAST_SUMMARY,
  })
  const match = drawerMatch()
  return {
    ok: true,
    floor,
    bundles: rankAll({
      pools: poolsFor(floor),
      budgets: retrievalBudgets,
      params: RANKER_DEFAULTS,
      querySlots: queries.slots,
      chapterRanges: new Map(),
      countTokens,
      keywordInjected: { lore: [match] },
    }),
    queries,
    keywordInjections: [match],
    queryRedundancy: queries.slots.map(() => null),
    staleCounts: { entities: 0, lore: 0, happenings: 0, threads: 0, chapters: 0 },
    injectedAwareness: [{ id: 'aware_vow', retrievalCount: 0 }],
    selectedLocationIds: [],
    timings: { totalMs: 0, syncMs: 0, embedMs: 0, knnMs: 0, rankMs: 0 },
  }
}

function captureInput(): CapturePayloadInput {
  return {
    branchId: 'br_main',
    targetEntryId: 'entry_46',
    actionId: 'act_5b7e4c2d-9a8e-4f2b-8c4d-5e6f3f9a2c11',
    entryNumber: 46,
    userAction: ACTION,
    chapterNumber: 4,
    // Local, so its clock reads 14:22:07 in every zone.
    capturedAt: new Date(2026, 11, 22, 14, 22, 7).getTime(),
    params: RANKER_DEFAULTS,
    settings: {
      retrievalBudgets,
      fullChapterInBuffer,
      partialChapterBuffer,
      protectedBuffer,
      // Only `inject` seats a keyword match.
      keywordRetrieval: { ...STORY_SETTINGS_DEFAULTS.keywordRetrieval, mode: 'inject' },
    },
    promptBuffer: LAST_REPLY,
    scanText: `${ACTION}\n${LAST_REPLY}`,
    outcome: {
      ok: true,
      mode: 'light',
      embeddingModelId: STORY_SETTINGS_DEFAULTS.embedding_model_id,
      success: retrieved(),
    },
  }
}

let built: ProbeCapturePayload | null = null

/**
 * A light capture of the turn that answered entry #46, in chapter 4. Built on the first call and
 * kept: at module load its token counts would build the tokenizer for every file that imports it.
 */
export function lightCapturePayload(): ProbeCapturePayload {
  built ??= buildCapturePayload(captureInput())
  return built
}

/** The row `captureQuery` reads for the light capture: its ten columns, in the query's order. */
export function lightCaptureRow(
  over: Partial<{
    id: string
    branchId: string
    capturedAt: number
    actionId: string
    targetEntryId: string
    summary: string
    payload: Uint8Array | null
  }> = {},
): readonly unknown[] {
  const light = lightCapturePayload()
  const {
    id = 'pc_light',
    branchId = light.branch_id,
    capturedAt = light.captured_at,
    actionId = light.action_id,
    targetEntryId = light.target_entry_id,
    summary = JSON.stringify(buildCaptureSummary(light)),
    payload = compressPayload({
      ...light,
      branch_id: branchId,
      captured_at: capturedAt,
      action_id: actionId,
      target_entry_id: targetEntryId,
    }),
  } = over
  return [
    id,
    branchId,
    capturedAt,
    light.capture_mode,
    light.failure_reason,
    payload?.byteLength ?? null,
    payload,
    summary,
    actionId,
    targetEntryId,
  ]
}
