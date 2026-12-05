import { registerProviderSecrets } from '@/lib/diagnostics'

import type { ProviderInstanceWithStub } from '../types'

let providers: ProviderInstanceWithStub[] = []

export function findTestProvider(providerId: string): ProviderInstanceWithStub | undefined {
  return providers.find((provider) => provider.id === providerId)
}

// The rehydrate registers the stored providers; a stub never reaches the store.
export function setTestProviders(nextProviders: ProviderInstanceWithStub[]): void {
  providers = [...nextProviders]
  for (const provider of providers) registerProviderSecrets(provider)
}

export function resetTestProviders(): void {
  providers = []
}
