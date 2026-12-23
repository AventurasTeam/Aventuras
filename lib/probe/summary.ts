import { z } from 'zod'

import { CAPTURE_FAILURE_STAGES, type DropReason, type ProbeCapturePayload } from '@/lib/db'
import { RETRIEVAL_TYPES } from '@/lib/retrieval'

/**
 * No capture list yet (M7b): this is its row, stored beside the payload so a list unpacks none
 * (probe.md → Capture format).
 */
export const captureSummarySchema = z
  .object({
    capture_version: z.number().int(),
    entry_number: z.number().int(),
    chapter_number: z.number().int(),
    action_excerpt: z.string(),
    /** funnels[type].selected_count: keyword seats included. */
    seated: z.object({
      entities: z.number().int().nonnegative(),
      lore: z.number().int().nonnegative(),
      happenings: z.number().int().nonnegative(),
      threads: z.number().int().nonnegative(),
      chapters: z.number().int().nonnegative(),
    }),
    /** Sum of funnels[type].tokens_used over the five types. */
    tokens_used: z.number(),
    /** Sum of funnels[type].type_budget over the five types. */
    tokens_budgeted: z.number(),
    /** Pool rows dropped over_budget or candidate_too_large, all five types. */
    skipped_for_budget: z.number().int().nonnegative(),
  })
  .and(
    z.union([
      z.object({ failure_stage: z.null(), failure_detail: z.null() }),
      z.object({ failure_stage: z.enum(CAPTURE_FAILURE_STAGES), failure_detail: z.string() }),
    ]),
  )

export type CaptureSummary = z.infer<typeof captureSummarySchema>

const BUDGET_DROPS: ReadonlySet<DropReason> = new Set<DropReason>([
  'over_budget',
  'candidate_too_large',
])

export function buildCaptureSummary(payload: ProbeCapturePayload): CaptureSummary {
  const { funnels, pools } = payload
  const total = (field: 'tokens_used' | 'type_budget'): number =>
    RETRIEVAL_TYPES.reduce((sum, type) => sum + funnels[type][field], 0)
  return {
    capture_version: payload.capture_version,
    entry_number: payload.entry_number,
    chapter_number: payload.chapter_number,
    action_excerpt: payload.action_excerpt,
    seated: {
      entities: funnels.entities.selected_count,
      lore: funnels.lore.selected_count,
      happenings: funnels.happenings.selected_count,
      threads: funnels.threads.selected_count,
      chapters: funnels.chapters.selected_count,
    },
    tokens_used: total('tokens_used'),
    tokens_budgeted: total('type_budget'),
    // Pool rows only: a cut keyword row can have ranked too, and both lists would count it twice.
    skipped_for_budget: RETRIEVAL_TYPES.reduce(
      (sum, type) => sum + pools[type].filter((row) => BUDGET_DROPS.has(row.drop_reason)).length,
      0,
    ),
    ...(payload.failure_stage === null
      ? { failure_stage: null, failure_detail: null }
      : { failure_stage: payload.failure_stage, failure_detail: payload.failure_detail }),
  }
}
