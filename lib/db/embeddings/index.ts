export type { VecTargetKind } from './vec-tables'
export {
  VEC_FAMILIES,
  deleteBranchModelVecOps,
  deleteBranchVecOps,
  ensureVecTables,
  ensureVecTablesSql,
  dimFamilyTables,
  familyTablesFor,
  findVecDims,
  isVecFamilyTable,
  listVecFamilyTables,
  vecRowPk,
  vecTableName,
} from './vec-tables'
export type { VecSourceGuard, VecWrite } from './ops'
export { deleteVecIdsOps, deleteVecOps, packFloat32, upsertVecOps } from './ops'
export type { KnnParams } from './knn'
export { knnQuery, unpackFloat32, vectorsByIdQuery } from './knn'
export type { EmbeddedFieldRow, StaleTargetRow } from './stale'
export {
  clearEmbeddingStaleFlagsOps,
  clearEmbeddingStaleOp,
  embeddedFieldsForTable,
  flagEmbeddingStaleOps,
  isEmbeddedSourceTable,
  flagBranchesEmbeddingStaleOps,
  KIND_FIELDS,
  partitionByStoredVector,
  recomputeStaleOps,
  SOURCE_TABLES,
} from './stale'
export { compositeText, parseSourceHash, sourceHash } from './source-hash'
export type { SourceHash } from './source-hash'
export type { StoryEmbeddingStatusRow } from './field-rows'
export {
  branchRowsQuery,
  countEmbeddableRows,
  countStaleRows,
  listStoryEmbeddingStatus,
  staleRowsQuery,
  toEmbeddedFieldRow,
} from './field-rows'
