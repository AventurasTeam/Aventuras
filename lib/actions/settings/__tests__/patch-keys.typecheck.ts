import type { ProviderTypeDefaults } from '@/lib/ai'

// Not a runtime test (no .test.ts): `pnpm typecheck` validates it. A patch's keys are closed sets,
// so a key its writer may not touch fails to compile where the patch is built.
import type { ProfilePatch, ProviderPatch } from '../element-patch'

export const _providerPatch: ProviderPatch = {
  set: { displayName: 'A', customHeaders: { 'X-A': '1' } },
  remove: ['embedBatchTokenLimit'],
}
// @ts-expect-error a provider's key is replaced, never removed
export const _removeKey: ProviderPatch = { remove: ['apiKey'] }
// @ts-expect-error favourites change only through their own writers
export const _setFavorites: ProviderPatch = { set: { favoriteModelIds: [] } }
// @ts-expect-error the model cache changes only through its own writers
export const _setCache: ProviderPatch = { set: { cachedModels: [] } }

export const _profilePatch: ProfilePatch = {
  set: { name: 'A', modelRef: { providerId: 'p', modelId: 'm' } },
  remove: ['description', 'customJson'],
}
// @ts-expect-error a profile's kind is fixed when it is created
export const _removeKind: ProfilePatch = { remove: ['kind'] }
// @ts-expect-error a required key can't be removed
export const _removeName: ProfilePatch = { remove: ['name'] }

// A role default takes ModelSettings' fields and no others, so a renamed or dropped field fails here.
export const _roleDefaults: ProviderTypeDefaults = {
  narrative: { modelId: 'm', temperature: 0.7 },
  agentProfiles: [
    { name: 'Fast tasks', description: 'd', defaults: { modelId: 'm', structuredOutput: 'auto' } },
  ],
  defaultAssignments: { classifier: 'Fast tasks' },
}
export const _roleDefaultUnknownKey: ProviderTypeDefaults = {
  narrative: {
    modelId: 'm',
    // @ts-expect-error ModelSettings has no thinkingBudget
    thinkingBudget: 1024,
  },
  agentProfiles: [],
  defaultAssignments: {},
}
