import { eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { ProviderDefaultsTable } from '@/lib/ai'
import {
  APP_SETTINGS_DEFAULTS,
  APP_SETTINGS_SINGLETON_ID,
  appSettings,
  type ProviderInstance,
} from '@/lib/db'
import { createTestDb } from '@/lib/db/__tests__/test-db'
import { appSettingsStore, rehydrateAppSettings, resetAllStores } from '@/lib/stores'

import { buildProfileSeedOps, resetProfiles } from './provider-defaults'

// A stand-in with ids the shipped table lacks, so a seed carrying them shows the fallback was read.
const FIXTURE_TABLE = vi.hoisted(
  (): ProviderDefaultsTable => ({
    anthropic: {
      narrative: { modelId: 'fixture-narrative', temperature: 0.7 },
      agentProfiles: [
        {
          name: 'Fixture agents',
          description: 'From the mocked table',
          defaults: { modelId: 'fixture-agent' },
        },
      ],
      defaultAssignments: { classifier: 'Fixture agents' },
    },
  }),
)

vi.mock('@/lib/ai', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  PROVIDER_DEFAULTS: FIXTURE_TABLE,
}))

let t: Awaited<ReturnType<typeof createTestDb>>

const ANTHROPIC: ProviderInstance = {
  id: 'prov-a',
  type: 'anthropic',
  displayName: 'Anthropic',
  apiKey: 'sk-ant-table',
  favoriteModelIds: [],
}

beforeEach(async () => {
  t = await createTestDb()
})
afterEach(() => {
  resetAllStores()
})

async function seedRow(provider: ProviderInstance): Promise<void> {
  await t.db.insert(appSettings).values({
    id: APP_SETTINGS_SINGLETON_ID,
    ...APP_SETTINGS_DEFAULTS,
    providers: [provider],
    defaultProviderId: provider.id,
  })
  expect(await rehydrateAppSettings(t.db)).toEqual({ status: 'ok' })
}

async function storedModels(): Promise<{
  models: [string, string | undefined][]
  assignedTo: string | undefined
}> {
  const [row] = await t.db
    .select({ profiles: appSettings.profiles, assignments: appSettings.assignments })
    .from(appSettings)
    .where(eq(appSettings.id, APP_SETTINGS_SINGLETON_ID))
  return {
    models: row.profiles.map((p) => [p.name, p.modelRef?.modelId]),
    assignedTo: row.profiles.find((p) => p.id === row.assignments.classifier)?.name,
  }
}

describe('the shipped table as the fallback', () => {
  it('buildProfileSeedOps reads PROVIDER_DEFAULTS when no table is given', async () => {
    await seedRow(ANTHROPIC)

    await t.runInTransaction(buildProfileSeedOps({ provider: ANTHROPIC }, t.db))

    expect(await storedModels()).toEqual({
      models: [
        ['Narrative', 'fixture-narrative'],
        ['Fixture agents', 'fixture-agent'],
      ],
      assignedTo: 'Fixture agents',
    })
  })

  it('resetProfiles reads PROVIDER_DEFAULTS when no table is given', async () => {
    await seedRow({
      ...ANTHROPIC,
      cachedModels: [{ id: 'fixture-narrative', listed: true }],
      cachedAt: 1,
    })

    expect(
      await resetProfiles(
        { profileIds: appSettingsStore.getAppSettings().profiles.map((p) => p.id) },
        { db: t.db, runInTransaction: t.runInTransaction },
      ),
    ).toEqual({
      path: 'defaults',
      sourceType: 'anthropic',
    })

    expect(await storedModels()).toEqual({
      models: [
        ['Narrative', 'fixture-narrative'],
        ['Fixture agents', undefined],
      ],
      assignedTo: 'Fixture agents',
    })
    expect(appSettingsStore.getAppSettings().profiles.map((p) => p.name)).toEqual([
      'Narrative',
      'Fixture agents',
    ])
  })
})
