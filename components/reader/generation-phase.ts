import type { GenerationPhase } from '@/components/compounds/generation-status-pill'
import { storySettingsGenerationPhase } from '@/components/story-settings/generation-run'
import { PER_TURN_KIND, type PerTurnPhaseName } from '@/lib/pipeline'

// `satisfies` is the guard: a phase added to the per-turn pipeline widens
// PerTurnPhaseName and fails the build here until it has a label.
const PILL_PHASE_BY_TURN_PHASE: Record<string, GenerationPhase | undefined> = {
  'user-action-translation': 'generating-narrative',
  retrieval: 'recalling-memory',
  narrative: 'generating-narrative',
  'piggyback-fallback-classifier': 'classifying',
} satisfies Record<PerTurnPhaseName, GenerationPhase>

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
  // Any other pipeline is named by its kind: its phases would borrow the turn's labels and
  // disagree with the other in-story screens.
  if (input.turnKind !== null && input.turnKind !== PER_TURN_KIND)
    return storySettingsGenerationPhase(input.turnKind)
  if (input.turnPhase !== null)
    return PILL_PHASE_BY_TURN_PHASE[input.turnPhase] ?? UNMAPPED_TURN_PHASE
  if (input.turnPending) return UNMAPPED_TURN_PHASE
  return input.refreshingSuggestions ? 'refreshing-suggestions' : undefined
}
