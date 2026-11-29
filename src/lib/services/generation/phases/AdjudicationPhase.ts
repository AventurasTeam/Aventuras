import type {
  AbortedEvent,
  ErrorEvent,
  GenerationEvent,
  PhaseCompleteEvent,
  PhaseStartEvent,
} from '../types'
import type { ActionInputType, Character, StoryEntry, StoryMode } from '#lib/types/index.ts'
import type { AdjudicationRequest } from '#lib/services/ai/index.ts'
import { isAbortError, NO_ACTIVITY, type ActivityReporter } from '#lib/services/activity/index.ts'
import {
  formatRoll,
  resolveAdjudication,
  rulesActor,
  type CheckRecord,
  type Rng,
  type Ruleset,
  type RulesActor,
} from '#lib/services/rules/index.ts'

/** The player's say over this action: let the adjudicator decide, insist on a roll, or refuse one. */
export type RollMode = 'auto' | 'roll' | 'skip'

/** A check already chosen for the action, e.g. by a tagged action choice. */
export interface CheckHint {
  skill?: string
  ability?: string
  dc: number
}

export interface AdjudicationDependencies {
  activity?: ActivityReporter
  adjudicateAction?: (
    request: AdjudicationRequest,
  ) => Promise<{ adjudication: unknown; failure?: string }>
  /** `declined` marks an action the player chose not to roll for, so replays honour it. */
  saveActionCheck?: (entryId: string, check: CheckRecord | null, declined: boolean) => Promise<void>
}

export interface AdjudicationInput {
  activityParentId?: string
  storyId: string
  storyMode: StoryMode
  ruleset: Ruleset | null
  actionEntry: StoryEntry
  actionType: ActionInputType
  characters: readonly Character[]
  recentEntries: readonly StoryEntry[]
  mode: RollMode
  hint?: CheckHint | null
  rng: Rng
  abortSignal?: AbortSignal
}

export type AdjudicationSkip =
  'disabled' | 'no_sheet' | 'not_needed' | 'declined' | 'reused' | 'no_check' | 'failed'

export interface AdjudicationResult {
  record: CheckRecord | null
  skippedReason?: AdjudicationSkip
}

/** Input types that are not attempts at anything. */
const NO_ROLL_TYPES: readonly ActionInputType[] = ['think', 'story']

const BARE_RULES = { v: 1, kind: 'npc', modules: {} } as const

export class AdjudicationPhase {
  constructor(private deps: AdjudicationDependencies) {}

  async *execute(input: AdjudicationInput): AsyncGenerator<GenerationEvent, AdjudicationResult> {
    yield { type: 'phase_start', phase: 'adjudication' } satisfies PhaseStartEvent
    const result = await this.run(input).catch((error: unknown) => error)

    if (isAbortError(result)) {
      yield { type: 'aborted', phase: 'adjudication' } satisfies AbortedEvent
      return { record: null, skippedReason: 'failed' }
    }
    if (result instanceof Error) {
      yield {
        type: 'error',
        phase: 'adjudication',
        error: result,
        fatal: false,
      } satisfies ErrorEvent
      return { record: null, skippedReason: 'failed' }
    }
    const outcome = result as AdjudicationResult
    yield {
      type: 'phase_complete',
      phase: 'adjudication',
      result: outcome,
    } satisfies PhaseCompleteEvent
    return outcome
  }

  private async run(input: AdjudicationInput): Promise<AdjudicationResult> {
    const { ruleset, actionEntry } = input
    const deps = this.deps
    const activity = deps.activity ?? NO_ACTIVITY
    if (!ruleset || input.storyMode === 'creative-writing' || !deps.adjudicateAction) {
      return { record: null, skippedReason: 'disabled' }
    }

    const existing = actionEntry.metadata?.check
    if (existing?.v === 1) {
      activity.recordStep('Roll', {
        parentId: input.activityParentId,
        status: 'skipped',
        detail: `reused: ${describe(existing)}`,
      })
      return { record: existing, skippedReason: 'reused' }
    }
    if (actionEntry.metadata?.checkDeclined) return { record: null, skippedReason: 'declined' }
    if (input.mode === 'skip') {
      await deps.saveActionCheck?.(actionEntry.id, null, true)
      return { record: null, skippedReason: 'declined' }
    }
    if (NO_ROLL_TYPES.includes(input.actionType) && input.mode !== 'roll') {
      return { record: null, skippedReason: 'not_needed' }
    }

    const protagonist = input.characters.find((c) => c.relationship === 'self')
    const actor = protagonist ? rulesActor(protagonist) : null
    if (!actor) return { record: null, skippedReason: 'no_sheet' }

    const scene = input.characters
      .filter((c) => c.status === 'active' && c.relationship !== 'self')
      .map((c) => ({ character: c, actor: rulesActor(c) }))
    const present: RulesActor[] = [
      actor,
      ...scene.map(
        ({ character, actor: other }) =>
          other ?? { characterId: character.id, name: character.name, rules: BARE_RULES },
      ),
    ]

    const resolve = (adjudication: unknown) =>
      resolveAdjudication(ruleset, adjudication, { actor, present, rng: input.rng })

    // A tagged choice settles the check itself; one that does not resolve falls to the adjudicator.
    const fromHint = input.hint
      ? resolve({
          needsCheck: true,
          reason: 'The chosen action calls for it.',
          kind: 'check',
          ...input.hint,
        })
      : null
    if (fromHint?.type === 'check') return this.keep(fromHint.record, input)

    const answer = await deps.adjudicateAction({
      storyId: input.storyId,
      ruleset,
      actor,
      scene: scene.map(({ character, actor: other }) => ({ name: character.name, actor: other })),
      userAction: actionEntry.content,
      recentEntries: input.recentEntries.filter((e) => e.id !== actionEntry.id),
      mustRoll: input.mode === 'roll',
      activityParentId: input.activityParentId,
      signal: input.abortSignal,
    })
    if (answer.failure) {
      activity.recordStep('Roll', {
        parentId: input.activityParentId,
        status: 'failed',
        error: answer.failure,
      })
      return { record: null, skippedReason: 'failed' }
    }
    const adjudication = answer.adjudication

    const outcome = resolve(adjudication)
    if (outcome.type === 'invalid') {
      activity.recordStep('Roll', {
        parentId: input.activityParentId,
        status: 'failed',
        error: `The adjudicator's answer could not be used: ${outcome.error}`,
      })
      return { record: null, skippedReason: 'failed' }
    }
    if (outcome.type === 'no-check') {
      activity.recordStep('Roll', {
        parentId: input.activityParentId,
        status: 'skipped',
        detail: outcome.reason ? `no roll: ${outcome.reason}` : 'no roll needed',
      })
      return { record: null, skippedReason: 'no_check' }
    }

    return this.keep(outcome.record, input)
  }

  private async keep(record: CheckRecord, input: AdjudicationInput): Promise<AdjudicationResult> {
    await this.deps.saveActionCheck?.(input.actionEntry.id, record, false)
    ;(this.deps.activity ?? NO_ACTIVITY).recordStep('Roll', {
      parentId: input.activityParentId,
      detail: describe(record),
    })
    return { record }
  }
}

function describe(record: CheckRecord): string {
  const against = record.dc === undefined ? '' : ` vs DC ${record.dc}`
  return `${record.label}: ${formatRoll(record)}${against} — ${record.outcome}`
}
