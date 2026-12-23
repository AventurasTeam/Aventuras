import type { DropReason, Entity, ThreadStatus, VecTargetKind } from '@/lib/db'
import type { KindedView } from '@/lib/world'

/** Row kind. Singular, matching VecTargetKind and the probe's target_kind. */
export type CandidateKind = VecTargetKind

export const TYPE_OF_KIND = {
  entity: 'entities',
  lore: 'lore',
  happening: 'happenings',
  thread: 'threads',
  chapter: 'chapters',
} as const satisfies Record<CandidateKind, string>

/**
 * Budget/pool key. Plural, matching stories.settings.retrievalBudgets. Derived
 * from the map rather than declared beside it: surjectivity is then structural,
 * so a type no kind maps to cannot exist to leave an undefined pool hole, and a
 * duplicated value fails the per-type literals that key on this.
 */
export type RetrievalType = (typeof TYPE_OF_KIND)[CandidateKind]

/** The five values of RetrievalType, for a caller that needs to enumerate them. */
export const RETRIEVAL_TYPES = Object.values(TYPE_OF_KIND) as readonly RetrievalType[]

/** Positional value-array query seam, matching lib/db/runtime/exec.ts's queryRows. */
export type QueryAll = (sql: string, params: unknown[]) => Promise<unknown[][]>

/**
 * What every candidate carries regardless of kind. Every field the ranker reads
 * is here or on the variant — it never queries for more, which is what makes it
 * replayable.
 */
type CandidateBase = {
  id: string
  /** Display name/title, denormalized for the probe's capture snapshot. */
  displayName: string
  /** Exactly the text the prompt will carry; token cost is measured on it. */
  renderedText: string
  /**
   * Cosine similarity to each query in this pass's stack, positionally aligned
   * with it. `null` means that query produced no vector this turn — which `0`, a
   * genuine orthogonal similarity, cannot be distinguished from.
   */
  sims: readonly (number | null)[]
  /** Unit-norm, same space as the queries. MMR's pairwise similarity input. */
  vector: Float32Array
  /** Chapters since the row became relevant, as retrieval.md → Scoring function ages each kind. */
  chaptersOld: number
  /** decay_resistance for awareness, priority/100 for lore, 0 for the rest. */
  pinSignal: number
  /** This row's own keyword terms found in the scan text; empty means no boost. */
  keywordHits: readonly string[]
  /** Flag at pool-build time. Stale rows never enter a pool, so this is false today. */
  embeddingStale: boolean
}

/** The three awareness-derived fields exist on no other kind. */
export type HappeningCandidate = CandidateBase & {
  kind: 'happening'
  /** common_knowledge = 1 skips recency and pin entirely. */
  commonKnowledge: boolean
  /** The entry the happening occurred at, for the chapter boost. */
  occurredAtEntryId: string | null
  /** Awareness rows that put this happening in the pool; retrieval_count targets. */
  awarenessIds: readonly string[]
}

/**
 * An entity as the ranker measured it (architecture.md → Entity state on the template surface):
 * the seated row carries this to the template, so what renders is what was measured.
 */
export type MeasuredEntity = KindedView & {
  name: string
  description: string | null
  status: Entity['status']
}

export type EntityCandidate = CandidateBase & { kind: 'entity'; entity: MeasuredEntity }

export type LoreCandidate = CandidateBase & { kind: 'lore' }

/** `status` is for the probe's capture: the ranker never reads it. */
export type ThreadCandidate = CandidateBase & { kind: 'thread'; status: ThreadStatus }

/** `chapterNumber`, the closed chapter's sequence number, is for the probe's capture alone. */
export type ChapterCandidate = CandidateBase & { kind: 'chapter'; chapterNumber: number }

/** One row that reached a type's ranker pool. */
export type Candidate =
  | HappeningCandidate
  | EntityCandidate
  | LoreCandidate
  | ThreadCandidate
  | ChapterCandidate

/**
 * A row a keyword hit seated directly (retrieval.md → Keyword injection). No vector,
 * sims or score — a peer of Candidate in `selected`, not a Candidate with holes.
 * `kind` excludes the boost-only types, keeping a `kind === 'happening'` narrow provable.
 */
export type InjectedRow =
  | {
      kind: 'entity'
      id: string
      displayName: string
      renderedText: string
      entity: MeasuredEntity
    }
  | { kind: 'lore'; id: string; displayName: string; renderedText: string }

/** Anything a type's budget paid for this turn, however it earned the seat. */
export type SeatedRow = Candidate | InjectedRow

/**
 * One keyword match, seated or cut. camelCase here; lib/probe maps it to the
 * snake_case CaptureKeywordInjection. Cut rows travel too, so the probe can show the
 * overflow order and the ranker filters on `seated` itself.
 */
export type KeywordInjection = {
  row: InjectedRow
  /** The normalized terms that fired, for the probe. */
  terms: readonly string[]
  /** Overflow ordering key: entities.priority / lore.priority. */
  priority: number
  /** Same formula the ranker costs a candidate with (retrieval.md → Token estimation). */
  tokensEstimated: number
  /** False when the row matched but the budget cap cut it. */
  seated: boolean
}

export const isHappeningCandidate = (c: SeatedRow): c is HappeningCandidate =>
  c.kind === 'happening'

export type { DropReason }

/**
 * Per-candidate trace, contract C4. camelCase here; lib/probe/payload.ts maps it to
 * the snake_case CaptureCandidate in lib/db/probe-capture-types.ts. Adding a field is
 * a contract change. Every scoring field is the value the scorer read,
 * post-clamp.
 */
export type CandidateTrace = {
  kind: CandidateKind
  id: string
  displayName: string
  /** Positionally aligned with the pass's query stack; null where that query had no vector. */
  sims: readonly (number | null)[]
  simBlend: number
  recencyFactor: number
  pinSignal: number
  chaptersOld: number
  /** Exactly the text the prompt will carry, and the tokenizer's input when the cost is computed rather than replayed from a capture. */
  renderedText: string | null
  /**
   * Happenings only. score() forces pinSignal 0 and recencyFactor 1 on these,
   * which a captured pin_signal of 0 cannot be distinguished from.
   */
  commonKnowledge?: boolean
  kwBoostValue: number
  chapterBoostApplied: boolean
  bypassTriggered: boolean
  finalScore: number
  /**
   * The post-MMR score the threshold walk compared (`mmr(c, S)`), null when the
   * candidate was pre-filtered out before MMR ran. `finalScore` is pre-MMR.
   */
  mmrScore: number | null
  /** null when the candidate was pre-filtered out before MMR ran. */
  mmrRank: number | null
  selected: boolean
  dropReason: DropReason
  /** null when the candidate was pre-filtered out — it can never be seated. */
  tokensEstimated: number | null
  embeddingStale: boolean
}

export type PoolFunnel = {
  poolSize: number
  preFilteredSize: number
  selectedCount: number
  tokensUsed: number
  typeBudget: number
}

export type RankedType = {
  /**
   * Injected rows first, then the ranked fill (retrieval.md → Budget-fill
   * termination). Widened past Candidate rather than split in two: a consumer that
   * forgot to merge would drop a row that already spent the budget.
   */
  selected: readonly SeatedRow[]
  traces: readonly CandidateTrace[]
  funnel: PoolFunnel
  /**
   * Every row that entered the pool, in input order. `selected` holds only the
   * seated ones, so a deep probe capture — which stores a vector per pool row —
   * has nowhere else to read them from.
   */
  pool: readonly Candidate[]
}

export type QueryWeights = {
  action: number
  digest: number
  summary: number
  /** Pooled across every emitted Q4, not one share per query (retrieval.md → Blending). */
  direct: number
}

/**
 * Every tunable the ranker reads. Frozen into each probe capture verbatim, and
 * readonly throughout: RANKER_DEFAULTS is exported from the barrel, so a
 * writable field would let one importer retune the ranker for every later reader
 * in the same process (code-conventions.md → Read-view immutability).
 */
export type RankerParams = {
  readonly weights: Readonly<QueryWeights>
  readonly lambda: Readonly<Record<RetrievalType, number>>
  /** Pin channel for types whose `lambda` is 0, where the decay exponent carries nothing. */
  readonly pinBoost: Readonly<Record<RetrievalType, number>>
  readonly lambdaDiv: number
  readonly kwBoost: number
  readonly tauRevive: number
  readonly minScoreThreshold: number
  readonly chapterBoost: number
  readonly preFilterTopN: number
  readonly typeOverhead: Readonly<Record<RetrievalType, number>>
}

/** Which slots had non-empty text and were submitted to the embedder. */
export type QueryTextPresence = readonly boolean[]

/** Which blend weight a query draws on. `direct` is pooled across every Q4. */
export type QuerySlot = 'action' | 'digest' | 'summary' | 'direct'

export type RankAllInput = {
  pools: Record<RetrievalType, readonly Candidate[]>
  budgets: Record<RetrievalType, number>
  params: RankerParams
  /** Must be the same order every candidate's `sims` was computed in; length is enforced. */
  querySlots: readonly QuerySlot[]
  /** Entry ids covered by each closed chapter, for the chapter-match boost. */
  chapterRanges: ReadonlyMap<string, ReadonlySet<string>>
  /** Injected so the ranker stays pure — tokens.ts is the production impl. */
  countTokens: (text: string) => number
  /**
   * Per-type seat lists (retrieval.md → `rank_all`'s `injected_by_type`). Shares
   * RankTypeInput's field name on purpose: the two are mutually unassignable, so
   * rankAll cannot pass `input` straight through to rankPerType.
   */
  keywordInjected?: Partial<Record<RetrievalType, readonly KeywordInjection[]>>
}
