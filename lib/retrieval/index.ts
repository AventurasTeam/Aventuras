export { awarenessScope, loadAwarenessForScene } from './awareness'
export type { AwarenessRow } from './awareness'
export { promptBufferTake, readPromptBuffer } from './buffer'
export type { BufferSettings } from './buffer'
export { KNN_K, RANKER_DEFAULTS, REDUNDANCY_K } from './constants'
export { readStructuralFloor } from './floor-read'
export type { FloorRead, FloorReadInput } from './floor-read'
export { buildKeywordInjections } from './injection'
export type {
  KeywordInjectionInput,
  KeywordInjections,
  KeywordRetrievalSettings,
} from './injection'
export { entityNameIndexFrom, matchTerms, normalizeTerm } from './name-index'
export type { EntityNameIndex } from './name-index'
export { buildStructuralFloor, filterEntityPool, filterLorePool, filterThreadPool } from './pools'
export type { EntityRow, LoreRow, StructuralFloor, ThreadRow } from './pools'
export {
  buildQueryStack,
  distributeQueryVectors,
  MAX_EMITTED_QUERIES,
  QUERY_SLOT_OF_SOURCE,
} from './queries'
export type { QuerySource, QuerySpec, QueryStack, QueryStackInput } from './queries'
export { rankAll, rankPerType, tokenCost, walkBudget } from './ranker'
export type { BudgetWalk, RankTypeInput, WalkRow } from './ranker'
export {
  chapterRenderedText,
  entityFraming,
  entityHead,
  entityRenderedText,
  entityStateLines,
  happeningRenderedText,
  HELD_ITEM_ID_STAND_IN,
  itemLine,
  lines,
  loreRenderedText,
  measuredEntity,
  threadRenderedText,
} from './rendered-text'
export type { StateLineOptions } from './rendered-text'
export { readRowCosts, rowsOverBudget } from './row-costs'
export type { RowCost, RowCosts, RowCostsInput, RowsOverBudget } from './row-costs'
export { RetrievalFaultError, runRetrieval } from './run'
export type {
  InjectedAwareness,
  QueryRedundancy,
  RetrievalDeps,
  RetrievalFailure,
  RetrievalOutcome,
  RetrievalParams,
  RetrievalPartial,
  RetrievalSuccess,
  RetrievalTimings,
} from './run'
export { buildScanText, readScanEntries } from './scan-surface'
export type { ScanSurfaceInput } from './scan-surface'
export { runSyncStage } from './sync'
export type { SyncStageDeps, SyncStageResult } from './sync'
export { countTokens, TOKENIZER_IDENTITY } from '@/lib/tokens'
export { RETRIEVAL_TYPES, TYPE_OF_KIND } from './types'
export type {
  Candidate,
  CandidateKind,
  CandidateTrace,
  ChapterCandidate,
  DropReason,
  EntityCandidate,
  InjectedRow,
  KeywordInjection,
  LoreCandidate,
  MeasuredEntity,
  PoolFunnel,
  QueryAll,
  QuerySlot,
  QueryTextPresence,
  QueryWeights,
  RankAllInput,
  RankedType,
  RankerParams,
  RetrievalType,
  SeatedRow,
  ThreadCandidate,
} from './types'
export { decodeVector } from './decode-vector'
export { cosine, VectorInvariantError } from './vector'
