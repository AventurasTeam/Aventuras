// Not a runtime test (no .test.ts): `pnpm typecheck` validates it. A patch's keys are closed sets,
// so a key its writer may not touch fails to compile where the patch is built.
import type { SQL } from 'drizzle-orm'

import type { ProviderTypeDefaults } from '@/lib/ai'
import type { ModelProfile, ProviderInstance } from '@/lib/db'

import type { AppSettingsOp } from '../commit-ops'
import {
  profilePatchExpr,
  providerPatchExpr,
  type ProfilePatch,
  type ProviderPatch,
} from '../element-patch'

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

// The expression writes only an element its patch produced: neither a bare element nor a
// hand-built pairing of one with a patch reaches it.
declare const _elem: SQL
declare const _provider: ProviderInstance
declare const _profile: ModelProfile
// @ts-expect-error a provider element is not an applied patch
export const _bareProvider = providerPatchExpr(_elem, _provider)
const _forgedPair = {
  element: _provider,
  patch: { set: {}, remove: [] },
  wipe: { kind: 'none' as const },
}
// @ts-expect-error only applyProviderPatch mints an applied provider patch
export const _forgedProvider = providerPatchExpr(_elem, _forgedPair)
// @ts-expect-error only applyProfilePatch mints an applied profile patch
export const _forgedProfile = profilePatchExpr(_elem, {
  element: _profile,
  patch: { set: {}, remove: [] },
})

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

// A kind added to or removed from AppSettingsOp fails `satisfies` here.
export const _opKinds = {
  'patch-provider': {
    kind: 'patch-provider',
    providerId: 'prov-1',
    patch: { set: { displayName: 'A' } },
  },
  'patch-profile': { kind: 'patch-profile', profileId: 'prof-a', patch: { remove: ['modelRef'] } },
  'set-assignment': { kind: 'set-assignment', agent: 'classifier', profileId: null },
} satisfies Record<AppSettingsOp['kind'], AppSettingsOp>
