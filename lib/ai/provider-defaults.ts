import type { AgentId, ModelSettings, ProviderInstance } from '../db'

/** One role's seeded model and call settings; derived from `ModelSettings`, so a field change reaches it. */
export type RoleDefaults = { modelId: string } & ModelSettings

export type ProviderTypeDefaults = {
  narrative: RoleDefaults
  agentProfiles: readonly { name: string; description: string; defaults: RoleDefaults }[]
  /** agent → a profile name from agentProfiles */
  defaultAssignments: Readonly<Partial<Record<AgentId, string>>>
}

export type ProviderDefaultsTable = Readonly<
  Partial<Record<ProviderInstance['type'], ProviderTypeDefaults>>
>

const FAST_TASKS = 'Fast tasks'
const HEAVY_REASONING = 'Heavy reasoning'

// A new agent fails typecheck here.
const DEFAULT_ASSIGNMENTS = {
  classifier: FAST_TASKS,
  translation: FAST_TASKS,
  suggestion: FAST_TASKS,
  'lore-mgmt': HEAVY_REASONING,
  retrieval: FAST_TASKS,
  'wizard-assist': FAST_TASKS,
} as const satisfies Record<AgentId, string>

function typeDefaults(ids: {
  narrative: string
  fast: string
  heavy: string
}): ProviderTypeDefaults {
  return {
    narrative: { modelId: ids.narrative },
    agentProfiles: [
      {
        name: FAST_TASKS,
        description: 'Cheap and quick, for routine agent tasks',
        defaults: { modelId: ids.fast, reasoning: 'low' },
      },
      {
        name: HEAVY_REASONING,
        description: 'Deeper reasoning, for chapter close',
        defaults: { modelId: ids.heavy, reasoning: 'high' },
      },
    ],
    defaultAssignments: DEFAULT_ASSIGNMENTS,
  }
}

/**
 * `Reset Profiles`' and onboarding's source, by provider type. NVIDIA NIM and OpenAI-compatible
 * have no entry and take the no-defaults path (C10).
 */
export const PROVIDER_DEFAULTS: ProviderDefaultsTable = {
  anthropic: typeDefaults({
    narrative: 'claude-opus-5-5',
    fast: 'claude-sonnet-5-5',
    heavy: 'claude-opus-5-5',
  }),
  openai: typeDefaults({ narrative: 'gpt-6.2-sol', fast: 'gpt-6-luna', heavy: 'gpt-6.2-sol' }),
  google: typeDefaults({
    narrative: 'gemini-pro-latest',
    fast: 'gemini-flash-lite-latest',
    heavy: 'gemini-pro-latest',
  }),
  openrouter: typeDefaults({
    narrative: 'z-ai/glm-5.3',
    fast: '~deepseek/deepseek-flash-latest',
    heavy: '~deepseek/deepseek-flash-latest',
  }),
  nanogpt: typeDefaults({
    narrative: 'z-ai/glm-5.3:thinking',
    fast: 'deepseek/deepseek-v4-flash-latest',
    heavy: 'deepseek/deepseek-v4-flash-latest',
  }),
}

/**
 * Whether a catalog fetch stored a list to check models against: `cachedAt` set and an entry
 * flagged `listed`; a kept custom entry and one a probe appended carry none (C10).
 */
export function hasFetchedModelList(
  provider: Pick<ProviderInstance, 'cachedAt' | 'cachedModels'>,
): boolean {
  if (provider.cachedAt === undefined) return false
  return (provider.cachedModels ?? []).some((model) => model.listed === true)
}

/**
 * The ids a default's model is checked against: a fetched list's flagged entries and the custom
 * ids; none without a fetched list (C10, R25).
 */
export function checkableModelIds(
  provider: Pick<ProviderInstance, 'cachedAt' | 'cachedModels' | 'customModelIds'>,
): string[] {
  if (!hasFetchedModelList(provider)) return []
  return [
    ...new Set([
      ...(provider.cachedModels ?? []).filter((model) => model.listed === true).map((m) => m.id),
      ...(provider.customModelIds ?? []),
    ]),
  ]
}

/** Whether the seed keeps a default's model: every model with no checkable ids (R25), else a listed one. */
export function seedKeepsModel(modelId: string, checkableIds: readonly string[]): boolean {
  return checkableIds.length === 0 || checkableIds.includes(modelId)
}
