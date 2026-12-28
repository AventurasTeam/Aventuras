import { z } from 'zod'

import { CAPTURE_FAILURE_STAGES, type DropReason, type ProbeCapturePayload } from '@/lib/db'
import { RETRIEVAL_TYPES, TYPE_OF_KIND } from '@/lib/retrieval'

/** A capture's list row, stored so a list unpacks no payload (probe.md → Capture format). */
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
    /** Sum of funnels[type].tokens_used over the five types, the finite ones only. */
    tokens_used: z.number(),
    /** Sum of funnels[type].type_budget over the five types, the finite ones only. */
    tokens_budgeted: z.number(),
    /** Pool rows dropped over_budget or candidate_too_large, plus cut keyword rows no pool holds. */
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

/** One type's rows skipped for budget (probe.md → Capture format), by the results it is handed. */
export function skippedForBudgetOf(
  /** The type's whole pool, never a filtered list. */
  rows: readonly { target_id: string; drop_reason: DropReason }[],
  /** The keyword matches of this type's kind. */
  matches: readonly { target_id: string; seated: boolean }[],
): number {
  const held = new Set(rows.map((row) => row.target_id))
  // A cut match a pool holds was ranked too: its pool outcome alone says whether it counts.
  const unrankedCuts = matches.filter(({ seated, target_id }) => !seated && !held.has(target_id))
  return rows.filter((row) => BUDGET_DROPS.has(row.drop_reason)).length + unrankedCuts.length
}

function skippedForBudget({ pools, keyword_injections }: ProbeCapturePayload): number {
  return RETRIEVAL_TYPES.reduce((total, type) => {
    const matches = keyword_injections.filter(
      ({ target_kind }) => TYPE_OF_KIND[target_kind] === type,
    )
    return total + skippedForBudgetOf(pools[type], matches)
  }, 0)
}

export function buildCaptureSummary(payload: ProbeCapturePayload): CaptureSummary {
  const { funnels } = payload
  // A bad budget leaves a figure NaN, and null once stored: a NaN added in makes the total null in
  // storage, which the schema refuses. Numbers only, so a BigInt still throws here and the writer
  // reports it.
  const total = (field: 'tokens_used' | 'type_budget'): number =>
    RETRIEVAL_TYPES.reduce((sum, type) => {
      const figure = funnels[type][field]
      return figure === null || (typeof figure === 'number' && !Number.isFinite(figure))
        ? sum
        : sum + figure
    }, 0)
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
    skipped_for_budget: skippedForBudget(payload),
    ...(payload.failure_stage === null
      ? { failure_stage: null, failure_detail: null }
      : { failure_stage: payload.failure_stage, failure_detail: payload.failure_detail }),
  }
}
