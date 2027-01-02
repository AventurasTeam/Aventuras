import type { GenerationPhase } from '@/components/compounds/generation-status-pill'
import { CHAPTER_CLOSE_KIND, CHAPTER_SUMMARY_REGEN_KIND } from '@/lib/chapters'
import { PERIODIC_CLASSIFIER_KIND } from '@/lib/classifier'
import type { PerTurnPhaseName } from '@/lib/pipeline'

// `satisfies` is the guard: a phase added to the per-turn pipeline widens
// PerTurnPhaseName and fails the build here until it has a label.
const PILL_PHASE_BY_TURN_PHASE: Record<string, GenerationPhase | undefined> = {
  'user-action-translation': 'generating-narrative',
  retrieval: 'recalling-memory',
  narrative: 'generating-narrative',
  'piggyback-fallback-classifier': 'classifying',
} satisfies Record<PerTurnPhaseName, GenerationPhase>

// Kind wins over phase: the map above covers only per-turn, so another pipeline
// would borrow its labels and disagree with Story Settings (generation-run.ts).
const PILL_PHASE_BY_RUN_KIND: Record<string, GenerationPhase | undefined> = {
  [CHAPTER_CLOSE_KIND]: 'closing-chapter',
  [CHAPTER_SUMMARY_REGEN_KIND]: 'regenerating-summary',
  // Not 'classifying': that phase is the per-turn piggyback fallback, the turn's own work.
  [PERIODIC_CLASSIFIER_KIND]: 'updating-memory',
}

// A run holds the pill from the moment it enters txState, which is before phase
// 0 names itself (RunState.currentPhase starts empty). Blanking there would hand
// the slot to the sticky memory error mid-turn, so an unnamed phase keeps the
// generic label.
const UNMAPPED_TURN_PHASE: GenerationPhase = 'generating-narrative'

/**
 * Resolves the reader's status-pill phase from live run state. `turnKind` and
 * `turnPhase` are the `kind` and `currentPhase` of the run owning the pill on this
 * branch (`pillRunOf`), both null when none runs. `turnPending` is the host's
 * Send holding its turn with no run registered, which keeps the turn's label; a refresh
 * shows only when neither holds.
 *
 * @returns The pill phase, or undefined when the pill should hide.
 */
export function readerPillPhase(input: {
  turnKind: string | null
  turnPhase: string | null
  refreshingSuggestions: boolean
  turnPending: boolean
}): GenerationPhase | undefined {
  if (input.turnPhase !== null)
    return (
      (input.turnKind === null ? undefined : PILL_PHASE_BY_RUN_KIND[input.turnKind]) ??
      PILL_PHASE_BY_TURN_PHASE[input.turnPhase] ??
      UNMAPPED_TURN_PHASE
    )
  if (input.turnPending) return UNMAPPED_TURN_PHASE
  return input.refreshingSuggestions ? 'refreshing-suggestions' : undefined
}
