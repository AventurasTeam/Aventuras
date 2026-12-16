import type { CapabilityOverride, ProviderCapabilities, ProviderInstance } from '../db'

/** Detected capabilities with the user's override keys over them. */
export type ModelCapabilities = ProviderCapabilities & CapabilityOverride

/**
 * The override spread over detection: an own override key wins, `false` included; a missing key
 * inherits detection. Neither: `undefined`.
 */
export function mergeModelCapabilities(
  detected: ProviderCapabilities | undefined,
  override: CapabilityOverride | undefined,
): ModelCapabilities | undefined {
  if (override === undefined) return detected
  return detected === undefined ? override : { ...detected, ...override }
}

/** A model's cached (detected) capabilities merged with its override. */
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
  return mergeModelCapabilities(detected, override)
}
