import type { ModelProfile, ProviderInstance } from '../db'
import { checkableModelIds, hasFetchedModelList } from './provider-defaults'

/** Why a profile can't run, as its card states it (app-settings.md → Per-profile error states). */
export type ProfileProblem =
  | { kind: 'no-model' }
  | { kind: 'provider-missing'; providerId: string }
  | { kind: 'key-missing'; providerId: string }
  | { kind: 'model-not-in-catalog'; providerId: string; modelId: string }

/**
 * The first problem that applies, in the order no-model, provider-missing, key-missing,
 * model-not-in-catalog, or null. Only OpenAI-compatible takes no key; a model is checked against a
 * fetched list's listed ids plus the custom ids, and with no fetched list nothing is missing (R25).
 */
export function profileProblemsOf(
  profile: Pick<ModelProfile, 'modelRef'>,
  providers: readonly ProviderInstance[],
): ProfileProblem | null {
  const ref = profile.modelRef
  if (ref === undefined) return { kind: 'no-model' }
  const provider = providers.find((candidate) => candidate.id === ref.providerId)
  if (provider === undefined) return { kind: 'provider-missing', providerId: ref.providerId }
  if (provider.type !== 'openai-compatible' && provider.apiKey.trim() === '') {
    return { kind: 'key-missing', providerId: provider.id }
  }
  if (hasFetchedModelList(provider) && !checkableModelIds(provider).includes(ref.modelId)) {
    return { kind: 'model-not-in-catalog', providerId: provider.id, modelId: ref.modelId }
  }
  return null
}
