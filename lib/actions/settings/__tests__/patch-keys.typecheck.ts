// Not a runtime test (no .test.ts): `pnpm typecheck` validates it. A patch's keys are closed sets,
// so a key its writer may not touch fails to compile where the patch is built.
import type { SQL } from 'drizzle-orm'

import type { ProviderTypeDefaults } from '@/lib/ai'
import type { DbCtx, ModelProfile, ProviderInstance } from '@/lib/db'

import type { AppSettingsOp } from '../commit-ops'
import {
  profilePatchExpr,
  providerPatchExpr,
  type ProfilePatch,
  type ProviderPatch,
} from '../element-patch'
import { storyDefaultsStatement, type DefaultStorySettingsPatch } from '../story-defaults'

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

export const _storyDefaultsPatch: DefaultStorySettingsPatch = {
  set: { classifierCadence: 7, composerWrapPov: 'third' },
  remove: ['chapterTokenThreshold'],
}
// @ts-expect-error the default embedder's own writers set its backend
export const _setDefaultBackend: DefaultStorySettingsPatch = { set: { embeddingBackend: 'local' } }
// @ts-expect-error the default embedder's own writers set its dimension
export const _setDefaultDim: DefaultStorySettingsPatch = { set: { effectiveDim: 512 } }
// @ts-expect-error the default embedding model is a column of its own
export const _setDefaultModelId: DefaultStorySettingsPatch = { set: { embedding_model_id: 'm' } }
// @ts-expect-error model overrides are per story, with no default
export const _setDefaultModels: DefaultStorySettingsPatch = { set: { models: {} } }
// @ts-expect-error the default palettes are a column of their own, one list per mode
export const _setDefaultPalette: DefaultStorySettingsPatch = { set: { suggestionCategories: [] } }
// @ts-expect-error the default embedder's own writers remove its dimension
export const _removeDefaultDim: DefaultStorySettingsPatch = { remove: ['effectiveDim'] }
type PaletteOp = Extract<AppSettingsOp, { kind: 'set-default-suggestion-categories' }>
export const _horrorPalette: PaletteOp = {
  kind: 'set-default-suggestion-categories',
  // @ts-expect-error a default palette belongs to a mode a story can have
  mode: 'horror',
  categories: [],
}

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

// The statement checks nothing itself: only an op planStoryDefaultsOp checked and parsed reaches it.
declare const _db: DbCtx['db']
const _rawCap = { kind: 'set-lore-create-cap' as const, value: 500 }
// @ts-expect-error a raw cap has passed no bound
export const _unplannedCap = storyDefaultsStatement(_db, _rawCap)
const _rawCategories = {
  kind: 'set-default-suggestion-categories' as const,
  mode: 'adventure' as const,
  categories: [],
}
// @ts-expect-error a raw palette has passed no parse
export const _unplannedCategories = storyDefaultsStatement(_db, _rawCategories)
// A patchable key beside it: alone, the backend would fail as sharing no key with `set`.
const _forgedPatch = {
  kind: 'patch-default-story-settings' as const,
  set: { classifierCadence: 7, embeddingBackend: 'local' as const },
  remove: [],
}
// @ts-expect-error only planStoryDefaultsOp mints a planned patch
export const _forgedDefaults = storyDefaultsStatement(_db, _forgedPatch)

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
  'patch-default-story-settings': {
    kind: 'patch-default-story-settings',
    patch: { set: { classifierCadence: 7 }, remove: ['chapterTokenThreshold'] },
  },
  'set-default-suggestion-categories': {
    kind: 'set-default-suggestion-categories',
    mode: 'adventure',
    categories: [],
  },
  'set-lore-create-cap': { kind: 'set-lore-create-cap', value: 3 },
} satisfies Record<AppSettingsOp['kind'], AppSettingsOp>
