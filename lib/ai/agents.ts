import {
  AGENT_IDS,
  GLOBAL_AGENT_IDS,
  STORY_AGENT_IDS,
  type AgentId,
  type StoryAgentId,
} from '@/lib/db'

export type ResolveTarget = AgentId | 'narrative'

// Targets that carry a per-story model override: narrative + the story-scoped
// agents. Mirrors stories.settings.models; both derive from the registry split.
export type StoryOverrideTarget = StoryAgentId | 'narrative'

/** Every target that carries a per-story override, narrative first — the Models tab's row order. */
export const STORY_OVERRIDE_TARGETS = [
  'narrative',
  ...STORY_AGENT_IDS,
] as const satisfies readonly StoryOverrideTarget[]

const GLOBAL_TARGET_IDS: ReadonlySet<string> = new Set(GLOBAL_AGENT_IDS)

// A target has a story scope unless it's a global agent (runs outside any story).
export function isStoryOverrideTarget(target: ResolveTarget): target is StoryOverrideTarget {
  return !GLOBAL_TARGET_IDS.has(target)
}

const STORY_TARGET_IDS: ReadonlySet<string> = new Set(STORY_OVERRIDE_TARGETS)

/** `isStoryOverrideTarget` for an untyped string: a route's `?slot=`, a stored failure's target. */
export function isStoryOverrideTargetValue(
  value: string | undefined,
): value is StoryOverrideTarget {
  return value !== undefined && STORY_TARGET_IDS.has(value)
}

/**
 * The agents some call resolves. `translation` has no caller yet (M8), nor `retrieval` until a
 * retrieval mode calls a model (parked).
 */
export const LIVE_AGENT_IDS = [
  'classifier',
  'suggestion',
  'lore-mgmt',
  'wizard-assist',
] as const satisfies readonly AgentId[]

export type LiveAgentId = (typeof LIVE_AGENT_IDS)[number]

export { AGENT_IDS, type AgentId }
