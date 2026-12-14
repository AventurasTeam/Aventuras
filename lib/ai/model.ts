import type { LanguageModel } from 'ai'

import { createProviderModel, type ProviderModelOptions } from './providers'
import { findTestProvider } from './stub/test-provider-registry'
import type { ProviderInstanceWithStub } from './types'

export function getModel(
  providerId: string,
  modelId: string,
  options: Omit<ProviderModelOptions, 'fetch'>,
  providers: readonly ProviderInstanceWithStub[],
): LanguageModel {
  // The call's resolved config, so a run keeps its own provider; then the test-only registry.
  const provider = providers.find((p) => p.id === providerId) ?? findTestProvider(providerId)

  if (provider === undefined) {
    throw new Error(`Provider "${providerId}" is not configured`)
  }

  return createProviderModel(provider, modelId, options)
}
