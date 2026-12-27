import type { CaptureFailureStage } from '@/lib/db'
import { t } from '@/lib/i18n'

// Lookups, not labels: a label resolved at module load would keep the language the app started in.
const STAGE_KEYS = {
  resolve: 'diagnostics:probe.stages.resolve',
  pre_read: 'diagnostics:probe.stages.pre_read',
  sync: 'diagnostics:probe.stages.sync',
  source_load: 'diagnostics:probe.stages.source_load',
  floor_queries: 'diagnostics:probe.stages.floor_queries',
  query_embed: 'diagnostics:probe.stages.query_embed',
  knn: 'diagnostics:probe.stages.knn',
  rank_chapters: 'diagnostics:probe.stages.rank_chapters',
  happenings_pool: 'diagnostics:probe.stages.happenings_pool',
  rank_all: 'diagnostics:probe.stages.rank_all',
} as const satisfies Record<CaptureFailureStage, string>

/** Where a captured pass failed, as a card and the failed notice word it. */
export function stageLabel(stage: CaptureFailureStage): string {
  return t(STAGE_KEYS[stage])
}
