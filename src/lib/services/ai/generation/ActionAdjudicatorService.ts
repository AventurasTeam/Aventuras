import type { ServiceId } from '#lib/stores/settings.svelte.ts'
import type { StoryEntry } from '#lib/types/index.ts'
import { BaseAIService } from '../BaseAIService'
import { ContextBuilder } from '#lib/services/context/index.ts'
import { createLogger } from '#lib/log.ts'
import { describeActivityError, isAbortError } from '#lib/services/activity/index.ts'
import {
  adjudicationGuidance,
  adjudicationSchema,
  formatStats,
  type Ruleset,
  type RulesActor,
} from '#lib/services/rules/index.ts'

const log = createLogger('ActionAdjudicator')

/** Recent entries the adjudicator reads; enough for the scene, short enough to stay cheap. */
const RECENT_ENTRIES = 4

export interface AdjudicationRequest {
  storyId: string | undefined
  ruleset: Ruleset
  actor: RulesActor
  /** Others in the scene; those without rules data are listed by name. */
  scene: readonly { name: string; actor: RulesActor | null }[]
  userAction: string
  recentEntries: readonly StoryEntry[]
  mustRoll: boolean
  activityParentId?: string
  signal?: AbortSignal
}

export class ActionAdjudicatorService extends BaseAIService {
  constructor(serviceId: ServiceId) {
    super(serviceId)
  }

  /** The adjudicator's raw answer, to be resolved by the rules host; null with a reason on failure. */
  async adjudicate(
    request: AdjudicationRequest,
  ): Promise<{ adjudication: unknown; failure?: string }> {
    const { ruleset, actor } = request
    const recentContext = request.recentEntries
      .slice(-RECENT_ENTRIES)
      .map((e) => `[${e.type === 'user_action' ? 'ACTION' : 'NARRATIVE'}]: ${e.content}`)
      .join('\n\n')
    const sceneCharacters = request.scene
      .map(({ name, actor: other }) => {
        const stats = other ? formatStats(ruleset, other) : ''
        return stats ? `• ${name} — ${stats}` : `• ${name}`
      })
      .join('\n')

    const ctx = request.storyId
      ? await ContextBuilder.forStory(request.storyId)
      : new ContextBuilder()
    ctx.add({
      protagonistName: actor.name,
      protagonistStats: formatStats(ruleset, actor),
      sceneCharacters,
      recentContext,
      userAction: request.userAction,
      mustRoll: request.mustRoll,
      rulesGuidance: adjudicationGuidance(ruleset, {
        actor,
        present: request.scene.flatMap((s) => (s.actor ? [s.actor] : [])),
        read: ruleset.read,
      }),
    })
    const { system, user } = await ctx.render('action-adjudicator')

    try {
      const adjudication = await this.generate(
        adjudicationSchema(ruleset),
        system,
        user,
        'action-adjudicator',
        request.activityParentId,
        request.signal,
      )
      return { adjudication }
    } catch (error) {
      if (isAbortError(error)) throw error
      log('Adjudication failed:', error)
      return { adjudication: null, failure: describeActivityError(error) }
    }
  }
}
