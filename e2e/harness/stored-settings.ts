import type { Page } from '@playwright/test'

import type { ModelProfile, ProviderInstance } from '@/lib/db'

import { queryApp } from './db'

/** The singleton's columns onboarding writes, parsed. */
export type StoredSettings = {
  providers: ProviderInstance[]
  profiles: ModelProfile[]
  assignments: Record<string, string>
  defaultProviderId: string | null
  embeddingModelId: string | null
  embeddingProviderId: string | null
  completedAt: number | null
  density: unknown
}

const SETTINGS_SQL = `SELECT providers, profiles, assignments, default_provider_id,
    embedding_model_id, embedding_provider_id, onboarding_completed_at,
    json_extract(appearance, '$.density')
  FROM app_settings WHERE id = 'singleton'`

export async function readStoredSettings(page: Page): Promise<StoredSettings> {
  const [
    [
      providers,
      profiles,
      assignments,
      defaultProviderId,
      embeddingModelId,
      embeddingProviderId,
      completedAt,
      density,
    ],
  ] = await queryApp(page, SETTINGS_SQL)
  return {
    providers: JSON.parse(providers as string) as ProviderInstance[],
    profiles: JSON.parse(profiles as string) as ModelProfile[],
    assignments: JSON.parse(assignments as string) as Record<string, string>,
    defaultProviderId: defaultProviderId as string | null,
    embeddingModelId: embeddingModelId as string | null,
    embeddingProviderId: embeddingProviderId as string | null,
    completedAt: completedAt === null ? null : Number(completedAt),
    density,
  }
}

export function narrativeOf(stored: StoredSettings): ModelProfile | undefined {
  return stored.profiles.find((profile) => profile.kind === 'narrative')
}
