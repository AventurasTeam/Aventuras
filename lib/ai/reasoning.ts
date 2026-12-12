import type { CallSettings } from 'ai'

import type { ReasoningLevel } from '../db'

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
