import type { LanguageModel } from 'ai'

import type { ProviderInstance } from '../db'
import { createProviderModel, type ProviderModelOptions } from './providers'
import { findTestProvider } from './stub/test-provider-registry'

export function getModel(
  providerId: string,
  modelId: string,
  options: Omit<ProviderModelOptions, 'fetch'>,
  providers: readonly ProviderInstance[],
): LanguageModel {
  // The providers the call resolved against, so a run keeps its own; then the test-only registry.
  const provider = providers.find((p) => p.id === providerId) ?? findTestProvider(providerId)

  if (provider === undefined) {
    throw new Error(`Provider "${providerId}" is not configured`)
  }

  return createProviderModel(provider, modelId, options)
}
