import { expect, type Page } from '@playwright/test'

import type { ModelProfile, ProviderInstance, StorySettings } from '@/lib/db'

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

const PROVIDERS_SQL = `SELECT providers FROM app_settings WHERE id = 'singleton'`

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

export async function readStoredProviders(page: Page): Promise<ProviderInstance[]> {
  const [[providers]] = await queryApp(page, PROVIDERS_SQL)
  return JSON.parse(providers as string) as ProviderInstance[]
}

/** Throws when the stored providers hold no `id`. */
export async function storedProvider(page: Page, id: string): Promise<ProviderInstance> {
  const provider = (await readStoredProviders(page)).find((p) => p.id === id)
  if (provider === undefined) throw new Error(`app_settings.providers holds no ${id}`)
  return provider
}

/** A story's stored settings, parsed and not validated. */
export async function readStorySettings(page: Page, storyId: string): Promise<StorySettings> {
  const rows = await queryApp(page, `SELECT settings FROM stories WHERE id = ?`, [storyId])
  expect(rows.length, `story ${storyId}`).toBe(1)
  return JSON.parse(rows[0]![0] as string) as StorySettings
}

export function narrativeOf(stored: StoredSettings): ModelProfile | undefined {
  return stored.profiles.find((profile) => profile.kind === 'narrative')
}
