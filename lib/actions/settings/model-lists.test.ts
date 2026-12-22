import { afterEach, describe, expect, it, vi } from 'vitest'

import { resolveModelCapabilities } from '@/lib/ai'
import {
  APP_SETTINGS_DEFAULTS,
  APP_SETTINGS_SINGLETON_ID,
  appSettings,
  type CapabilityOverride,
  type DbCtx,
  type ProviderInstance,
  type SqlOp,
} from '@/lib/db'
import { createTestDb } from '@/lib/db/__tests__/test-db'
import { appSettingsStore, rehydrateAppSettings, resetAllStores } from '@/lib/stores'

import {
  addCustomModelId,
  addFavoriteModel,
  removeCustomModelId,
  removeFavoriteModel,
} from './model-lists'

afterEach(() => {
  resetAllStores()
})

// Spelled in parts: the retired tagged-block flag's name appears in no source file.
const RETIRED_FLAG = ['tagged', 'Block', 'Reliable'].join('')

const P1: ProviderInstance = {
  id: 'p1',
  type: 'openai-compatible',
  displayName: 'Local',
  apiKey: 'k',
  endpoint: 'http://x/v1',
  favoriteModelIds: ['a'],
  cachedModels: [{ id: 'listed', capabilities: { embedding: false }, listed: true }],
  customModelIds: ['c'],
}

// No custom-id list at all: an absent list must read as empty and never be created by a no-op.
const P2: ProviderInstance = {
  id: 'p2',
  type: 'anthropic',
  displayName: 'Anthropic',
  apiKey: 'k2',
  favoriteModelIds: [],
}

async function seed(p1: ProviderInstance = P1) {
  const t = await createTestDb()
  await t.db
    .insert(appSettings)
    .values({ id: APP_SETTINGS_SINGLETON_ID, ...APP_SETTINGS_DEFAULTS, providers: [p1, P2] })
  const hydrated = await rehydrateAppSettings(t.db)
  if (hydrated.status !== 'ok') throw new Error(`seed rejected: ${hydrated.error}`)
  const runInTransaction = vi.fn((ops: SqlOp[]) => t.runInTransaction(ops))
  const ctx: DbCtx = { db: t.db, runInTransaction }
  const row = () =>
    t.sqlite.prepare(`SELECT * FROM app_settings WHERE id = 'singleton'`).get() as Record<
      string,
      unknown
    >
  const provider = (id: string): ProviderInstance => {
    const stored = JSON.parse(row().providers as string) as ProviderInstance[]
    const found = stored.find((p) => p.id === id)
    if (found === undefined) throw new Error(`no stored provider ${id}`)
    return found
  }
  // The store's re-read fails while the writer's own column still lands.
  const corruptAppearance = () =>
    t.sqlite.exec(`UPDATE app_settings SET appearance = json('{"density":"x"}')`)
  return { sqlite: t.sqlite, ctx, runInTransaction, row, provider, corruptAppearance }
}

describe('addFavoriteModel / removeFavoriteModel', () => {
  it('adds an id after the existing favourites', async () => {
    const s = await seed()

    await addFavoriteModel('p1', 'b', s.ctx)

    expect(s.provider('p1').favoriteModelIds).toEqual(['a', 'b'])
  })

  it('lands both of two concurrent adds for different ids', async () => {
    const s = await seed()

    await Promise.all([addFavoriteModel('p1', 'b', s.ctx), addFavoriteModel('p1', 'c', s.ctx)])

    expect([...s.provider('p1').favoriteModelIds].sort()).toEqual(['a', 'b', 'c'])
  })

  it('removes one id and keeps the rest', async () => {
    const s = await seed({ ...P1, favoriteModelIds: ['a', 'b'] })

    await removeFavoriteModel('p1', 'a', s.ctx)

    expect(s.provider('p1').favoriteModelIds).toEqual(['b'])
  })

  it('leaves the column text unchanged for a present add and an absent remove', async () => {
    const s = await seed()
    const before = s.row().providers

    await addFavoriteModel('p1', 'a', s.ctx)
    await removeFavoriteModel('p1', 'zz', s.ctx)

    expect(s.runInTransaction).toHaveBeenCalledTimes(2)
    expect(s.row().providers).toBe(before)
  })

  it('adds an id the row lacks while the stale store still holds it', async () => {
    const s = await seed()
    // Behind the store's back (which keeps ['a']): the row's favourites become ['z'].
    s.sqlite.exec(
      `UPDATE app_settings SET providers = json_set(providers, '$[0].favoriteModelIds', json('["z"]'))`,
    )

    await addFavoriteModel('p1', 'a', s.ctx)

    expect(s.provider('p1').favoriteModelIds).toEqual(['z', 'a'])
  })

  it('removes an id the row holds while the stale store lacks it', async () => {
    const s = await seed()
    // Behind the store's back (which keeps ['a']): the row's favourites become ['a', 'z'].
    s.sqlite.exec(
      `UPDATE app_settings SET providers = json_set(providers, '$[0].favoriteModelIds', json('["a","z"]'))`,
    )

    await removeFavoriteModel('p1', 'z', s.ctx)

    expect(s.provider('p1').favoriteModelIds).toEqual(['a'])
  })
})

describe('addCustomModelId / removeCustomModelId', () => {
  it('starts a list on a provider that has none', async () => {
    const s = await seed()

    await addCustomModelId('p2', 'x', s.ctx)

    expect(s.provider('p2').customModelIds).toEqual(['x'])
  })

  it('appends after the existing custom ids', async () => {
    const s = await seed()

    await addCustomModelId('p1', 'd', s.ctx)

    expect(s.provider('p1').customModelIds).toEqual(['c', 'd'])
  })

  it('lands both of two concurrent adds for different ids', async () => {
    const s = await seed()

    await Promise.all([addCustomModelId('p1', 'd', s.ctx), addCustomModelId('p1', 'e', s.ctx)])

    expect([...(s.provider('p1').customModelIds ?? [])].sort()).toEqual(['c', 'd', 'e'])
  })

  it('leaves the column text unchanged for a present add and an absent remove, an absent list included', async () => {
    const s = await seed()
    const before = s.row().providers

    await addCustomModelId('p1', 'c', s.ctx)
    await removeCustomModelId('p1', 'zz', s.ctx)
    await removeCustomModelId('p2', 'zz', s.ctx)

    expect(s.runInTransaction).toHaveBeenCalledTimes(3)
    expect(s.row().providers).toBe(before)
    expect('customModelIds' in s.provider('p2')).toBe(false)
  })

  it('drops the id’s cached entry when no fetch listed it, keeping its favourite and overrides', async () => {
    const seeded: ProviderInstance = {
      ...P1,
      favoriteModelIds: ['c'],
      customModelIds: ['c', 'd'],
      cachedModels: [
        { id: 'listed', capabilities: { embedding: false }, listed: true },
        { id: 'c', capabilities: { embedding: true, embeddingDim: 768 } },
        { id: 'd', capabilities: { embedding: true, embeddingDim: 384 } },
      ],
      cachedAt: 1000,
      capabilityOverrides: { c: { embedding: true } },
      contextWindowOverrides: { c: 4096 },
    }
    const s = await seed(seeded)

    await removeCustomModelId('p1', 'c', s.ctx)

    expect(s.runInTransaction).toHaveBeenCalledTimes(1)
    expect(s.provider('p1')).toEqual({
      ...seeded,
      customModelIds: ['d'],
      cachedModels: [
        { id: 'listed', capabilities: { embedding: false }, listed: true },
        { id: 'd', capabilities: { embedding: true, embeddingDim: 384 } },
      ],
    })
  })

  it('keeps the id’s cached entry when the last fetch listed it', async () => {
    const seeded: ProviderInstance = {
      ...P1,
      favoriteModelIds: ['c'],
      customModelIds: ['c'],
      cachedModels: [{ id: 'c', capabilities: { contextWindow: 8192 }, listed: true }],
      cachedAt: 1000,
      capabilityOverrides: { c: { reasoning: true } },
    }
    const s = await seed(seeded)

    await removeCustomModelId('p1', 'c', s.ctx)

    expect(s.provider('p1')).toEqual({ ...seeded, customModelIds: [] })
  })

  it('changes nothing for an id that is not custom, its unlisted cached entry included', async () => {
    const s = await seed({
      ...P1,
      customModelIds: ['c'],
      cachedModels: [
        { id: 'listed', capabilities: { embedding: false }, listed: true },
        { id: 'probed', capabilities: { embedding: true, embeddingDim: 384 } },
      ],
    })
    const before = s.row().providers

    await removeCustomModelId('p1', 'probed', s.ctx)

    expect(s.runInTransaction).toHaveBeenCalledTimes(1)
    expect(s.row().providers).toBe(before)
  })

  it('leaves a provider with no cache without one', async () => {
    const { cachedModels: _cache, ...uncached } = P1
    const s = await seed({ ...uncached, customModelIds: ['c'] })

    await removeCustomModelId('p1', 'c', s.ctx)

    expect(s.provider('p1').customModelIds).toEqual([])
    expect('cachedModels' in s.provider('p1')).toBe(false)
  })
})

describe('addCustomModelId with an override', () => {
  it('writes the id and its override in one transaction, and the merge reads it', async () => {
    const s = await seed()

    await addCustomModelId('p1', 'emb', s.ctx, { override: { embedding: true } })

    expect(s.runInTransaction).toHaveBeenCalledTimes(1)
    expect(s.provider('p1').customModelIds).toEqual(['c', 'emb'])
    expect(s.provider('p1').capabilityOverrides).toEqual({ emb: { embedding: true } })
    expect(
      resolveModelCapabilities('p1', 'emb', appSettingsStore.getAppSettings().providers),
    ).toEqual({ embedding: true })
  })

  it('sets the override on an id already stored, adding no second copy', async () => {
    const s = await seed()

    await addCustomModelId('p1', 'c', s.ctx, { override: { embedding: true } })

    expect(s.provider('p1').customModelIds).toEqual(['c'])
    expect(s.provider('p1').capabilityOverrides).toEqual({ c: { embedding: true } })
  })

  it('refuses an override key the schema lacks, before any SQL', async () => {
    const s = await seed()
    const before = s.row()
    const override = { [RETIRED_FLAG]: true } as unknown as Partial<CapabilityOverride>

    await expect(addCustomModelId('p1', 'emb', s.ctx, { override })).rejects.toThrow()

    expect(s.runInTransaction).not.toHaveBeenCalled()
    expect(s.row()).toEqual(before)
  })
})

describe.each(['claude-3.5', 'org/model:tag'])('model id %s', (modelId) => {
  it('round-trips literally through every list writer', async () => {
    const s = await seed()

    await addFavoriteModel('p1', modelId, s.ctx)
    await addCustomModelId('p1', modelId, s.ctx, { override: { embedding: true } })
    expect(s.provider('p1').favoriteModelIds).toEqual(['a', modelId])
    expect(s.provider('p1').customModelIds).toEqual(['c', modelId])
    expect(Object.keys(s.provider('p1').capabilityOverrides ?? {})).toEqual([modelId])

    await removeFavoriteModel('p1', modelId, s.ctx)
    await removeCustomModelId('p1', modelId, s.ctx)
    expect(s.provider('p1').favoriteModelIds).toEqual(['a'])
    expect(s.provider('p1').customModelIds).toEqual(['c'])
  })
})

describe('model-list writers — refusals and a failed re-read', () => {
  const writers: [string, (ctx: DbCtx, providerId: string, modelId: string) => Promise<void>][] = [
    ['addFavoriteModel', (ctx, p, m) => addFavoriteModel(p, m, ctx)],
    ['removeFavoriteModel', (ctx, p, m) => removeFavoriteModel(p, m, ctx)],
    ['addCustomModelId', (ctx, p, m) => addCustomModelId(p, m, ctx)],
    ['removeCustomModelId', (ctx, p, m) => removeCustomModelId(p, m, ctx)],
  ]

  it.each(writers)(
    '%s refuses a provider the store does not hold, before any SQL',
    async (_name, write) => {
      const s = await seed()
      const before = s.row()

      await expect(write(s.ctx, 'gone', 'b')).rejects.toMatchObject({
        name: 'AppSettingsStaleReferenceError',
        missingProviderIds: ['gone'],
      })

      expect(s.runInTransaction).not.toHaveBeenCalled()
      expect(s.row()).toEqual(before)
    },
  )

  it.each(writers)(
    '%s refuses a provider the row lost after the store read it, writing nothing',
    async (_name, write) => {
      const s = await seed()
      s.sqlite.exec(`UPDATE app_settings SET providers = json_remove(providers, '$[0]')`)
      const before = s.row()

      await expect(write(s.ctx, 'p1', 'b')).rejects.toMatchObject({
        name: 'AppSettingsStaleReferenceError',
        missingProviderIds: ['p1'],
      })

      expect(s.row()).toEqual(before)
      expect(appSettingsStore.getAppSettings().providers.map((p) => p.id)).toEqual(['p2'])
    },
  )

  it.each(writers)('%s refuses an empty model id, before any SQL', async (_name, write) => {
    const s = await seed()
    const before = s.row()

    await expect(write(s.ctx, 'p1', '')).rejects.toThrow('A model id is required')

    expect(s.runInTransaction).not.toHaveBeenCalled()
    expect(s.row()).toEqual(before)
  })

  const landed: Record<string, [string, (p: ProviderInstance) => void]> = {
    addFavoriteModel: ['b', (p) => expect(p.favoriteModelIds).toEqual(['a', 'b'])],
    removeFavoriteModel: ['a', (p) => expect(p.favoriteModelIds).toEqual([])],
    addCustomModelId: ['d', (p) => expect(p.customModelIds).toEqual(['c', 'd'])],
    removeCustomModelId: ['c', (p) => expect(p.customModelIds).toEqual([])],
  }

  it.each(writers)(
    '%s throws the stale-store error after a landed write, and the row holds it',
    async (name, write) => {
      const s = await seed()
      const [modelId, check] = landed[name]
      s.corruptAppearance()

      await expect(write(s.ctx, 'p1', modelId)).rejects.toHaveProperty(
        'name',
        'AppSettingsStaleStoreError',
      )

      check(s.provider('p1'))
    },
  )
})
