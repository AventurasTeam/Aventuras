import { afterEach, describe, expect, it, vi } from 'vitest'

import {
  APP_SETTINGS_DEFAULTS,
  APP_SETTINGS_SINGLETON_ID,
  appSettings,
  type DbCtx,
  type ProviderInstance,
  type SqlOp,
} from '@/lib/db'
import { createTestDb } from '@/lib/db/__tests__/test-db'
import { rehydrateAppSettings, resetAllStores } from '@/lib/stores'

import {
  clearDetectedContextWindow,
  setCapabilityOverride,
  setContextWindowOverride,
  type CapabilityOverrideChange,
} from './model-overrides'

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
  favoriteModelIds: [],
  cachedModels: [
    { id: 'm1', capabilities: { toolCalling: true, contextWindow: 8192 } },
    { id: 'm2', capabilities: { contextWindow: 4096 } },
  ],
  cachedAt: 1_700_000_000_000,
}

// Overrides for the same model id on a sibling, which no write on p1 may touch.
const P2: ProviderInstance = {
  id: 'p2',
  type: 'anthropic',
  displayName: 'Anthropic',
  apiKey: 'k2',
  favoriteModelIds: [],
  capabilityOverrides: { m1: { reasoning: true } },
  contextWindowOverrides: { m1: 1000 },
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
  return { ctx, runInTransaction, row, provider, corruptAppearance }
}

describe('setCapabilityOverride', () => {
  it('stores an explicit false over a detected true and leaves the detected entry alone', async () => {
    const s = await seed()

    await setCapabilityOverride('p1', 'm1', { set: { toolCalling: false } }, s.ctx)

    expect(s.provider('p1').capabilityOverrides).toEqual({ m1: { toolCalling: false } })
    expect(s.provider('p1').cachedModels).toEqual(P1.cachedModels)
  })

  it('adds a key beside the ones the model already overrides', async () => {
    const s = await seed({ ...P1, capabilityOverrides: { m1: { reasoning: true } } })

    await setCapabilityOverride('p1', 'm1', { set: { structuredOutput: true } }, s.ctx)

    expect(s.provider('p1').capabilityOverrides).toEqual({
      m1: { reasoning: true, structuredOutput: true },
    })
  })

  it('deletes a removed key and keeps the rest', async () => {
    const s = await seed({
      ...P1,
      capabilityOverrides: { m1: { reasoning: true, toolCalling: false } },
    })

    await setCapabilityOverride('p1', 'm1', { remove: ['toolCalling'] }, s.ctx)

    expect(s.provider('p1').capabilityOverrides).toEqual({ m1: { reasoning: true } })
  })

  it('drops a model whose last key is removed, never storing {}', async () => {
    const s = await seed({
      ...P1,
      capabilityOverrides: { m1: { toolCalling: false }, m2: { embedding: true } },
    })

    await setCapabilityOverride('p1', 'm1', { remove: ['toolCalling'] }, s.ctx)

    expect(s.provider('p1').capabilityOverrides).toEqual({ m2: { embedding: true } })
  })

  it('stores nothing for a model when the only change removes a key it lacks', async () => {
    const s = await seed()

    await setCapabilityOverride('p1', 'm1', { remove: ['reasoning'] }, s.ctx)

    expect(Object.keys(s.provider('p1').capabilityOverrides ?? {})).toEqual([])
  })

  it('stores matryoshkaDims deduplicated and sorted ascending', async () => {
    const s = await seed()

    await setCapabilityOverride('p1', 'm1', { set: { matryoshkaDims: [1024, 256, 256] } }, s.ctx)

    expect(s.provider('p1').capabilityOverrides).toEqual({ m1: { matryoshkaDims: [256, 1024] } })
  })

  it('replaces a stored matryoshkaDims whole rather than merging it', async () => {
    const s = await seed({
      ...P1,
      capabilityOverrides: { m1: { matryoshkaDims: [256, 512, 1024] } },
    })

    await setCapabilityOverride('p1', 'm1', { set: { matryoshkaDims: [128] } }, s.ctx)

    expect(s.provider('p1').capabilityOverrides).toEqual({ m1: { matryoshkaDims: [128] } })
  })

  it('stores the Matryoshka editor’s switch and rungs beside the embedding flag', async () => {
    const s = await seed({ ...P1, capabilityOverrides: { m1: { embedding: true } } })

    await setCapabilityOverride(
      'p1',
      'm1',
      { set: { matryoshkaSupported: true, matryoshkaDims: [512, 256] } },
      s.ctx,
    )

    expect(s.provider('p1').capabilityOverrides).toEqual({
      m1: { embedding: true, matryoshkaSupported: true, matryoshkaDims: [256, 512] },
    })
  })

  it('stores the input window, then clears it and keeps the embedding flag', async () => {
    const s = await seed({ ...P1, capabilityOverrides: { m1: { embedding: true } } })

    await setCapabilityOverride('p1', 'm1', { set: { maxInputTokens: 512 } }, s.ctx)
    expect(s.provider('p1').capabilityOverrides).toEqual({
      m1: { embedding: true, maxInputTokens: 512 },
    })

    await setCapabilityOverride('p1', 'm1', { remove: ['maxInputTokens'] }, s.ctx)
    expect(s.provider('p1').capabilityOverrides).toEqual({ m1: { embedding: true } })
  })

  it("leaves the other provider's overrides for the same model id alone", async () => {
    const s = await seed()
    const sibling = s.provider('p2')

    await setCapabilityOverride('p1', 'm1', { set: { reasoning: false } }, s.ctx)

    expect(s.provider('p2')).toEqual(sibling)
  })

  const refusals: [string, CapabilityOverrideChange][] = [
    [
      'a set key the schema lacks',
      { set: { [RETIRED_FLAG]: true } } as unknown as CapabilityOverrideChange,
    ],
    [
      'a remove key the schema lacks',
      { remove: ['contextWindow'] } as unknown as CapabilityOverrideChange,
    ],
    ['one key both set and removed', { set: { reasoning: true }, remove: ['reasoning'] }],
    ['a value the schema rejects', { set: { matryoshkaDims: [0] } }],
    [
      'a value of the wrong type',
      { set: { toolCalling: 'yes' } } as unknown as CapabilityOverrideChange,
    ],
  ]

  it.each(refusals)(
    'refuses %s before any SQL, leaving the row as it was',
    async (_label, change) => {
      const s = await seed()
      const before = s.row()

      await expect(setCapabilityOverride('p1', 'm1', change, s.ctx)).rejects.toThrow()

      expect(s.runInTransaction).not.toHaveBeenCalled()
      expect(s.row()).toEqual(before)
    },
  )
})

describe('setContextWindowOverride', () => {
  it('sets a figure beside the figures of other models, leaving the detected window alone', async () => {
    const s = await seed({ ...P1, contextWindowOverrides: { m2: 2048 } })

    await setContextWindowOverride('p1', 'm1', 32768, s.ctx)

    expect(s.provider('p1').contextWindowOverrides).toEqual({ m2: 2048, m1: 32768 })
    expect(s.provider('p1').cachedModels).toEqual(P1.cachedModels)
  })

  it('replaces a figure already set', async () => {
    const s = await seed({ ...P1, contextWindowOverrides: { m1: 16384 } })

    await setContextWindowOverride('p1', 'm1', 32768, s.ctx)

    expect(s.provider('p1').contextWindowOverrides).toEqual({ m1: 32768 })
  })

  it('deletes the key for null and keeps the others', async () => {
    const s = await seed({ ...P1, contextWindowOverrides: { m1: 32768, m2: 2048 } })

    await setContextWindowOverride('p1', 'm1', null, s.ctx)

    expect(s.provider('p1').contextWindowOverrides).toEqual({ m2: 2048 })
  })

  it.each([0, -1, 1.5, Number.NaN, 2 ** 53])('refuses %s before any SQL', async (tokens) => {
    const s = await seed()
    const before = s.row()

    await expect(setContextWindowOverride('p1', 'm1', tokens, s.ctx)).rejects.toThrow()

    expect(s.runInTransaction).not.toHaveBeenCalled()
    expect(s.row()).toEqual(before)
  })
})

describe('clearDetectedContextWindow', () => {
  it("removes only contextWindow from that model's cached capabilities", async () => {
    const s = await seed({
      ...P1,
      capabilityOverrides: { m1: { reasoning: true } },
      contextWindowOverrides: { m1: 1024 },
    })

    await clearDetectedContextWindow('p1', 'm1', s.ctx)

    expect(s.provider('p1')).toEqual({
      ...P1,
      cachedModels: [
        { id: 'm1', capabilities: { toolCalling: true } },
        { id: 'm2', capabilities: { contextWindow: 4096 } },
      ],
      capabilityOverrides: { m1: { reasoning: true } },
      contextWindowOverrides: { m1: 1024 },
    })
  })

  it('drops capabilities when contextWindow was its only key', async () => {
    const s = await seed()

    await clearDetectedContextWindow('p1', 'm2', s.ctx)

    expect(s.provider('p1').cachedModels).toEqual([
      { id: 'm1', capabilities: { toolCalling: true, contextWindow: 8192 } },
      { id: 'm2' },
    ])
  })

  it('leaves a provider as it was when the model has no cached entry, or there is no cache', async () => {
    const s = await seed()
    const before = s.row().providers

    await clearDetectedContextWindow('p1', 'absent', s.ctx)
    await clearDetectedContextWindow('p2', 'm1', s.ctx)

    expect(s.row().providers).toBe(before)
    expect('cachedModels' in s.provider('p2')).toBe(false)
  })
})

describe.each(['claude-3.5', 'org/model:tag'])('model id %s', (modelId) => {
  it('is a literal key of the capability override map, set then removed', async () => {
    const s = await seed()

    await setCapabilityOverride('p1', modelId, { set: { reasoning: true } }, s.ctx)
    expect(Object.keys(s.provider('p1').capabilityOverrides ?? {})).toEqual([modelId])
    expect(s.provider('p1').capabilityOverrides?.[modelId]).toEqual({ reasoning: true })

    await setCapabilityOverride('p1', modelId, { remove: ['reasoning'] }, s.ctx)
    expect(Object.keys(s.provider('p1').capabilityOverrides ?? {})).toEqual([])
  })

  it('is a literal key of the window override map, set then removed', async () => {
    const s = await seed()

    await setContextWindowOverride('p1', modelId, 4096, s.ctx)
    expect(Object.keys(s.provider('p1').contextWindowOverrides ?? {})).toEqual([modelId])
    expect(s.provider('p1').contextWindowOverrides?.[modelId]).toBe(4096)

    await setContextWindowOverride('p1', modelId, null, s.ctx)
    expect(Object.keys(s.provider('p1').contextWindowOverrides ?? {})).toEqual([])
  })

  it('clears the detected window of its own cached entry alone', async () => {
    const s = await seed({
      ...P1,
      cachedModels: [
        { id: modelId, capabilities: { contextWindow: 8192, toolCalling: true } },
        { id: 'claude-3', capabilities: { contextWindow: 4096 } },
      ],
    })

    await clearDetectedContextWindow('p1', modelId, s.ctx)

    expect(s.provider('p1').cachedModels).toEqual([
      { id: modelId, capabilities: { toolCalling: true } },
      { id: 'claude-3', capabilities: { contextWindow: 4096 } },
    ])
  })
})

describe('a __proto__ model id', () => {
  it.each<[string, (ctx: DbCtx) => Promise<void>]>([
    [
      'setCapabilityOverride',
      (ctx) => setCapabilityOverride('p1', '__proto__', { set: { reasoning: true } }, ctx),
    ],
    ['setContextWindowOverride', (ctx) => setContextWindowOverride('p1', '__proto__', 4096, ctx)],
  ])('%s refuses it before any SQL, since the re-read would drop the key', async (_name, write) => {
    const s = await seed()
    const before = s.row()

    await expect(write(s.ctx)).rejects.toThrow('"__proto__" can\'t key a model override')

    expect(s.runInTransaction).not.toHaveBeenCalled()
    expect(s.row()).toEqual(before)
  })
})

describe('override writers — refusals and a failed re-read', () => {
  const writers: [string, (ctx: DbCtx, providerId: string) => Promise<void>][] = [
    [
      'setCapabilityOverride',
      (ctx, id) => setCapabilityOverride(id, 'm1', { set: { reasoning: true } }, ctx),
    ],
    ['setContextWindowOverride', (ctx, id) => setContextWindowOverride(id, 'm1', 32768, ctx)],
    ['clearDetectedContextWindow', (ctx, id) => clearDetectedContextWindow(id, 'm1', ctx)],
  ]

  it.each(writers)(
    '%s refuses a provider the store does not hold, before any SQL',
    async (_name, write) => {
      const s = await seed()
      const before = s.row()

      await expect(write(s.ctx, 'gone')).rejects.toMatchObject({
        name: 'AppSettingsStaleReferenceError',
        missingProviderIds: ['gone'],
      })

      expect(s.runInTransaction).not.toHaveBeenCalled()
      expect(s.row()).toEqual(before)
    },
  )

  const landed: Record<string, (p: ProviderInstance) => void> = {
    setCapabilityOverride: (p) =>
      expect(p.capabilityOverrides).toEqual({ m1: { reasoning: true } }),
    setContextWindowOverride: (p) => expect(p.contextWindowOverrides).toEqual({ m1: 32768 }),
    clearDetectedContextWindow: (p) =>
      expect(p.cachedModels?.[0]).toEqual({ id: 'm1', capabilities: { toolCalling: true } }),
  }

  it.each(writers)(
    '%s throws the stale-store error after a landed write, and the row holds it',
    async (name, write) => {
      const s = await seed()
      s.corruptAppearance()

      await expect(write(s.ctx, 'p1')).rejects.toHaveProperty('name', 'AppSettingsStaleStoreError')

      landed[name](s.provider('p1'))
    },
  )
})
