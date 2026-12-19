import {
  AGENT_IDS,
  checkableModelIds,
  normalizeModelCatalog,
  seedKeepsModel,
  type AgentId,
  type CatalogEntry,
  type ProviderDefaultsTable,
  type ProviderTypeDefaults,
} from '@/lib/ai'
import { providerInstanceSchema, type CachedModel, type ProviderInstance } from '@/lib/db'

/** Step 2's types, in canon's order. */
export const ONBOARDING_PROVIDER_TYPES = [
  'openrouter',
  'nanogpt',
  'nvidia-nim',
  'openai-compatible',
] as const
export type OnboardingProviderType = (typeof ONBOARDING_PROVIDER_TYPES)[number]

type OnboardingProviderFields = {
  id: string
  apiKey: string
  /** The list the fetch returned and when it resolved; null when it failed. */
  fetched: { entries: readonly CatalogEntry[]; at: number } | null
}

/** What Step 3 holds at the exit: the minted id, the typed values, the fetch's outcome. */
export type OnboardingProviderInput =
  | (OnboardingProviderFields & { type: Exclude<OnboardingProviderType, 'openai-compatible'> })
  | (OnboardingProviderFields & { type: 'openai-compatible'; endpoint: string })

/** A provider embedder's probed dimension, stored in the inserted provider's cache (C7). */
export type OnboardingProbedEmbedder = { modelId: string; dim: number }

// Stored English data, as the shipped entries' descriptions are.
const SINGLE_MODEL_PROFILE = { name: 'Default', description: 'One model for every task' }

type FetchedCache = Pick<ProviderInstance, 'cachedModels' | 'cachedAt'>

// `listed` on every entry and the fetch's time, so C10's fetched-list predicate reads it fetched.
function fetchedCache(fetched: OnboardingProviderInput['fetched']): FetchedCache {
  if (fetched === null) return {}
  return {
    cachedModels: normalizeModelCatalog(fetched.entries).map((model) => ({
      ...model,
      listed: true as const,
    })),
    cachedAt: fetched.at,
  }
}

// As the dimension writer stores one: both keys together, an absent model appended unlisted.
function withProbedDim(
  models: readonly CachedModel[],
  probed: OnboardingProbedEmbedder,
): CachedModel[] {
  const dim = { embedding: true, embeddingDim: probed.dim }
  if (!models.some((model) => model.id === probed.modelId)) {
    return [...models, { id: probed.modelId, capabilities: dim }]
  }
  return models.map((model) =>
    model.id === probed.modelId
      ? { ...model, capabilities: { ...model.capabilities, ...dim } }
      : model,
  )
}

/**
 * The provider the exit inserts, parsed (throws `ZodError`): the typed values, the fetched list as
 * its cache, and a probed dimension in that cache (C7). A failed fetch stores no list.
 */
export function buildOnboardingProvider(
  input: OnboardingProviderInput,
  displayName: string,
  probed: OnboardingProbedEmbedder | null,
): ProviderInstance {
  const { cachedModels, cachedAt } = fetchedCache(input.fetched)
  const models = probed === null ? cachedModels : withProbedDim(cachedModels ?? [], probed)
  return providerInstanceSchema.parse({
    id: input.id,
    type: input.type,
    displayName,
    apiKey: input.apiKey,
    ...(input.type === 'openai-compatible' ? { endpoint: input.endpoint.trim() } : {}),
    favoriteModelIds: [],
    ...(models !== undefined ? { cachedModels: models } : {}),
    ...(cachedAt !== undefined ? { cachedAt } : {}),
  })
}

/** The one entry not detected as embedding, when the list holds exactly one. */
export function singleChatModelId(entries: readonly CatalogEntry[]): string | null {
  const chat = entries.filter((entry) => entry.embedding !== true)
  return chat.length === 1 ? chat[0].id : null
}

/** D2's one-model table: the narrative and `Default` on the model, every agent on `Default`. */
export function singleModelDefaults(
  type: OnboardingProviderType,
  modelId: string,
): ProviderDefaultsTable {
  const defaultAssignments: Partial<Record<AgentId, string>> = {}
  for (const agent of AGENT_IDS) defaultAssignments[agent] = SINGLE_MODEL_PROFILE.name
  const entry: ProviderTypeDefaults = {
    narrative: { modelId },
    agentProfiles: [{ ...SINGLE_MODEL_PROFILE, defaults: { modelId } }],
    defaultAssignments,
  }
  const table: Partial<Record<OnboardingProviderType, ProviderTypeDefaults>> = {}
  table[type] = entry
  return table
}

/** The seed's table: the one-model table for an OpenAI-compatible list of one chat model. */
export function onboardingSeedTable(
  input: OnboardingProviderInput,
  table: ProviderDefaultsTable,
): ProviderDefaultsTable {
  if (input.type !== 'openai-compatible' || input.fetched === null) return table
  const modelId = singleChatModelId(input.fetched.entries)
  return modelId === null ? table : singleModelDefaults(input.type, modelId)
}

/** The narrative model the seed leaves set, by the builder's own rule; null when it leaves none. */
export function onboardingNarrativeModel(
  input: OnboardingProviderInput,
  table: ProviderDefaultsTable,
): string | null {
  const entry = onboardingSeedTable(input, table)[input.type]
  if (entry === undefined) return null
  const { modelId } = entry.narrative
  return seedKeepsModel(modelId, checkableModelIds(fetchedCache(input.fetched))) ? modelId : null
}
