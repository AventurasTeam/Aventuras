import type { CapabilityOverride, ProviderCapabilities, ProviderInstance } from '../db'

/** Detected capabilities with the user's override keys over them. */
export type ModelCapabilities = ProviderCapabilities & CapabilityOverride

/**
 * The cached (detected) capabilities with the model's override spread over them: an own override
 * key wins, `false` included, and a key it lacks inherits detection. A custom id with only an
 * override resolves to it; no cached entry and no override resolves to `undefined`.
 */
export function resolveModelCapabilities(
  providerId: string,
  modelId: string,
  providers: readonly ProviderInstance[],
): ModelCapabilities | undefined {
  const provider = providers.find((p) => p.id === providerId)
  if (provider === undefined) return undefined
  const detected = provider.cachedModels?.find((m) => m.id === modelId)?.capabilities
  const overrides = provider.capabilityOverrides
  // hasOwn: a model id such as `constructor` must not read Object.prototype.
  const override =
    overrides !== undefined && Object.hasOwn(overrides, modelId) ? overrides[modelId] : undefined
  if (override === undefined) return detected
  return detected === undefined ? override : { ...detected, ...override }
}
