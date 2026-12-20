import type { CallSettings } from 'ai'

import type { ReasoningLevel } from '../db'
import type { ProviderInstanceWithStub } from './types'

export { REASONING_LEVELS, type ReasoningLevel } from '../db'

type SdkReasoningLevel = Exclude<NonNullable<CallSettings['reasoning']>, 'provider-default'>
type MissingFromTuple = Exclude<SdkReasoningLevel, ReasoningLevel>
type MissingFromSdk = Exclude<ReasoningLevel, SdkReasoningLevel>

// Each fails `pnpm typecheck` when the SDK's levels and REASONING_LEVELS part ways, so a new SDK
// level gets a stored place before anything sends it, and a dropped one leaves the stored set.
export const _everySdkLevelStored: [MissingFromTuple] extends [never]
  ? true
  : ['REASONING_LEVELS lacks an SDK level', MissingFromTuple] = true
export const _everyStoredLevelInSdk: [MissingFromSdk] extends [never]
  ? true
  : ['REASONING_LEVELS holds a level the SDK lacks', MissingFromSdk] = true

/** The level a call sends: undefined when the model's resolved reasoning flag is false. */
export function sentReasoningOf(
  level: ReasoningLevel | undefined,
  reasoningCapability: boolean | undefined,
): ReasoningLevel | undefined {
  return reasoningCapability === false ? undefined : level
}

/** On at every level but `none`; `none` is a value sent, asking the model not to reason. */
export function isReasoningOn(level: ReasoningLevel | undefined): boolean {
  return level !== undefined && level !== 'none'
}

// NanoGPT publishes a model's thinking variant as its own id (`zai-org/glm-5:thinking`), which
// usually always reasons; some turn off at `none`. The suffix is NanoGPT's naming alone.
export function reasoningIsEnforced(
  type: ProviderInstanceWithStub['type'],
  modelId: string,
): boolean {
  return type === 'nanogpt' && /[-:]thinking(?::.+)?$/i.test(modelId)
}

/** What a model allows: `enforced` always reasons, `unsupported` takes no level. */
export type ReasoningCapability = 'enforced' | 'supported' | 'unsupported'

/**
 * The capability from the model's resolved `reasoning` flag (detected, under the user's override).
 * Only `false` is unsupported; an unknown flag is supported. A thinking variant is read from its
 * id, since a custom id carries no detected flag.
 */
export function reasoningCapabilityOf(
  type: ProviderInstanceWithStub['type'],
  modelId: string,
  flag: boolean | undefined,
): ReasoningCapability {
  if (flag === false) return 'unsupported'
  if (reasoningIsEnforced(type, modelId)) return 'enforced'
  return 'supported'
}
