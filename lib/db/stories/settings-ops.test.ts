import type { DatabaseSync } from 'node:sqlite'

import { beforeEach, describe, expect, it } from 'vitest'

import {
  clearSwapTargetOp,
  embeddingTargetKey,
  sameEmbeddingTarget,
  setSettingsKeysOps,
  setSwapTargetOp,
  setSwapTargetDimOp,
  setEmbeddingTargetOp,
  storyEmbeddingTarget,
  type EmbeddingTarget,
} from './settings-ops'
import { storySettingsSchema, type StorySettings } from './story-config-schema'
import { createTestDb } from '../__tests__/test-db'

describe('story settings ops', () => {
  let sqlite: DatabaseSync
  let runInTransaction: (ops: { sql: string; params: unknown[] }[]) => Promise<void>
  const now = Date.now()
  const NOW = now
  const LOCAL_TARGET = { modelId: 'new-model', backend: 'local' } as const
  const PROVIDER_TARGET = {
    modelId: 'text-embedding-3-small',
    backend: 'provider',
    providerId: 'prov1',
  } as const

  beforeEach(async () => {
    const testDb = await createTestDb()
    sqlite = testDb.sqlite
    runInTransaction = testDb.runInTransaction

    // Seed a story with valid settings containing embedding_model_id: 'old-model'
    const settings: StorySettings = {
      chapterTokenThreshold: 24000,
      chapterAutoClose: true,
      fullChapterInBuffer: false,
      partialChapterBuffer: 10,
      protectedBuffer: 10,
      classifierCadence: 5,
      classifierContextEntries: 4,
      piggybackMode: 'off',
      classifierMentionedPlaces: false,
      embeddingBackend: 'local',
      embedding_model_id: 'old-model',
      retrievalBudgets: {
        entities: 1200,
        lore: 1800,
        happenings: 1500,
        threads: 400,
        chapters: 600,
      },
      keywordRetrieval: {
        mode: 'boost',
        budgetShare: 0.5,
        scanEntries: 1,
        cascade: false,
        cascadeMaxDepth: 2,
      },
      probe_mode_active: false,
      composerModesEnabled: false,
      composerWrapPov: 'third',
      suggestionsEnabled: false,
      suggestionCount: 3,
      suggestionCategories: [],
      translation: {
        enabled: false,
        targetLanguage: null,
        granularToggles: {
          narrative: false,
          entityNames: false,
          entityDescriptions: false,
          lore: false,
          threads: false,
          happenings: false,
          chapterMeta: false,
        },
      },
      models: {},
      activePackId: null,
      packVariables: {},
    }

    sqlite
      .prepare(
        `insert into stories (id, title, settings, created_at, updated_at) values (?, ?, ?, ?, ?)`,
      )
      .run('s1', 'Test Story', JSON.stringify(settings), now, now)
  })

  function readSettings(storyId: string): StorySettings {
    const row = sqlite.prepare('select settings from stories where id = ?').get(storyId) as {
      settings: string
    }
    return storySettingsSchema.parse(JSON.parse(row.settings))
  }

  function readUpdatedAt(storyId: string): number {
    const row = sqlite.prepare('select updated_at from stories where id = ?').get(storyId) as {
      updated_at: number
    }
    return row.updated_at
  }

  it('setSwapTargetOp writes the marker and preserves sibling keys', async () => {
    await runInTransaction([
      setSwapTargetOp('s1', LOCAL_TARGET, NOW, { sourceDim: 384, targetDim: 768 }),
    ])
    const settings = readSettings('s1')
    expect(settings.embedding_swap_target).toBe('new-model')
    expect(settings.embedding_swap_source_dim).toBe(384)
    expect(settings.embedding_swap_target_dim).toBe(768)
    expect(settings.embedding_model_id).toBe('old-model')
  })

  it('clearSwapTargetOp removes the key entirely', async () => {
    await runInTransaction([setSwapTargetOp('s1', LOCAL_TARGET, NOW)])
    await runInTransaction([clearSwapTargetOp('s1', NOW)])
    const settings = readSettings('s1')
    expect('embedding_swap_target' in settings).toBe(false)
  })

  it('setSwapTargetOp records the target backend and provider id', async () => {
    await runInTransaction([setSwapTargetOp('s1', PROVIDER_TARGET, NOW)])
    const settings = readSettings('s1')
    expect(settings.embedding_swap_target).toBe('text-embedding-3-small')
    expect(settings.embedding_swap_backend).toBe('provider')
    expect(settings.embedding_swap_provider_id).toBe('prov1')
    // The flip has not happened yet: the story is still on its own backend.
    expect(settings.embeddingBackend).toBe('local')
  })

  it('setSwapTargetOp omits the provider id for a local target', async () => {
    await runInTransaction([setSwapTargetOp('s1', PROVIDER_TARGET, NOW)])
    await runInTransaction([setSwapTargetOp('s1', LOCAL_TARGET, NOW)])
    const settings = readSettings('s1')
    // A null in a json_patch DELETES the key rather than writing a JSON null,
    // which the settings Zod would reject — a stale provider id must not survive.
    expect('embedding_swap_provider_id' in settings).toBe(false)
    expect(settings.embedding_swap_backend).toBe('local')
  })

  it('setSwapTargetDimOp fills in a target dim the marker was written without', async () => {
    // A cross-backend swap can only learn the target's dim from its first embed,
    // so the marker is written with a null and patched once the answer arrives.
    await runInTransaction([
      setSwapTargetOp('s1', PROVIDER_TARGET, NOW, { sourceDim: 384, targetDim: null }),
    ])
    expect('embedding_swap_target_dim' in readSettings('s1')).toBe(false)

    const laterTime = NOW + 1000
    await runInTransaction([setSwapTargetDimOp('s1', 1536, laterTime)])

    const settings = readSettings('s1')
    expect(settings.embedding_swap_target_dim).toBe(1536)
    // The rest of the marker is untouched — this patches one key, not the target.
    expect(settings.embedding_swap_target).toBe('text-embedding-3-small')
    expect(settings.embedding_swap_source_dim).toBe(384)
    expect(readUpdatedAt('s1')).toBe(laterTime)
  })

  it('clearSwapTargetOp removes every marker key, including source and target dimensions', async () => {
    await runInTransaction([
      setSwapTargetOp('s1', PROVIDER_TARGET, NOW, { sourceDim: 384, targetDim: 1536 }),
    ])
    await runInTransaction([clearSwapTargetOp('s1', NOW)])
    const settings = readSettings('s1')
    expect('embedding_swap_target' in settings).toBe(false)
    expect('embedding_swap_backend' in settings).toBe(false)
    expect('embedding_swap_provider_id' in settings).toBe(false)
    expect('embedding_swap_source_dim' in settings).toBe(false)
    expect('embedding_swap_target_dim' in settings).toBe(false)
  })

  it('setEmbeddingTargetOp flips backend and provider id with the model', async () => {
    await runInTransaction([
      setEmbeddingTargetOp('s1', PROVIDER_TARGET, NOW, { dropEffectiveDim: false }),
    ])
    const settings = readSettings('s1')
    expect(settings.embedding_model_id).toBe('text-embedding-3-small')
    expect(settings.embeddingBackend).toBe('provider')
    expect(settings.embedding_provider_id).toBe('prov1')
  })

  it('setEmbeddingTargetOp drops the provider id when flipping to local', async () => {
    await runInTransaction([
      setEmbeddingTargetOp('s1', PROVIDER_TARGET, NOW, { dropEffectiveDim: false }),
    ])
    await runInTransaction([
      setEmbeddingTargetOp('s1', LOCAL_TARGET, NOW, { dropEffectiveDim: false }),
    ])
    const settings = readSettings('s1')
    expect(settings.embeddingBackend).toBe('local')
    expect('embedding_provider_id' in settings).toBe(false)
  })

  it.each([true, false])(
    'setEmbeddingTargetOp drops effectiveDim on a flip to local, told dropEffectiveDim: %s',
    async (dropEffectiveDim) => {
      await runInTransaction([
        setEmbeddingTargetOp('s1', PROVIDER_TARGET, NOW, { dropEffectiveDim: false }),
        {
          sql: `UPDATE stories SET settings = json_patch(settings, json(?)) WHERE id = ?`,
          params: [JSON.stringify({ effectiveDim: 512 }), 's1'],
        },
      ])
      expect(readSettings('s1').effectiveDim).toBe(512)

      await runInTransaction([setEmbeddingTargetOp('s1', LOCAL_TARGET, NOW, { dropEffectiveDim })])

      // Truncation is provider-only, so on a local story the dim describes nothing
      // while still reading as a live setting to anything that forgets to check.
      expect('effectiveDim' in readSettings('s1')).toBe(false)
    },
  )

  it('setEmbeddingTargetOp drops effectiveDim on a flip to a provider when told to', async () => {
    await runInTransaction([
      setEmbeddingTargetOp('s1', PROVIDER_TARGET, NOW, { dropEffectiveDim: false }),
      {
        sql: `UPDATE stories SET settings = json_patch(settings, json(?)) WHERE id = ?`,
        params: [JSON.stringify({ effectiveDim: 512 }), 's1'],
      },
    ])

    await runInTransaction([
      setEmbeddingTargetOp(
        's1',
        { modelId: 'other', backend: 'provider', providerId: 'prov2' },
        NOW,
        { dropEffectiveDim: true },
      ),
    ])

    const settings = readSettings('s1')
    expect(settings.embedding_model_id).toBe('other')
    expect('effectiveDim' in settings).toBe(false)
  })

  it('setEmbeddingTargetOp keeps effectiveDim when flipping to another provider untold', async () => {
    await runInTransaction([
      setEmbeddingTargetOp('s1', PROVIDER_TARGET, NOW, { dropEffectiveDim: false }),
      {
        sql: `UPDATE stories SET settings = json_patch(settings, json(?)) WHERE id = ?`,
        params: [JSON.stringify({ effectiveDim: 512 }), 's1'],
      },
    ])

    await runInTransaction([
      setEmbeddingTargetOp(
        's1',
        { modelId: 'other', backend: 'provider', providerId: 'prov2' },
        NOW,
        { dropEffectiveDim: false },
      ),
    ])

    expect(readSettings('s1').effectiveDim).toBe(512)
  })

  it('setEmbeddingTargetOp flips the recorded model', async () => {
    await runInTransaction([
      setEmbeddingTargetOp('s1', LOCAL_TARGET, NOW, { dropEffectiveDim: false }),
    ])
    const settings = readSettings('s1')
    expect(settings.embedding_model_id).toBe('new-model')
  })

  it('setSwapTargetOp updates updated_at to the given timestamp', async () => {
    const laterTime = NOW + 1000
    await runInTransaction([setSwapTargetOp('s1', LOCAL_TARGET, laterTime)])
    expect(readUpdatedAt('s1')).toBe(laterTime)
  })

  it('clearSwapTargetOp updates updated_at to the given timestamp', async () => {
    const laterTime = NOW + 1000
    await runInTransaction([setSwapTargetOp('s1', LOCAL_TARGET, NOW)])
    await runInTransaction([clearSwapTargetOp('s1', laterTime)])
    expect(readUpdatedAt('s1')).toBe(laterTime)
  })

  it('setEmbeddingTargetOp updates updated_at to the given timestamp', async () => {
    const laterTime = NOW + 1000
    await runInTransaction([
      setEmbeddingTargetOp('s1', LOCAL_TARGET, laterTime, { dropEffectiveDim: false }),
    ])
    expect(readUpdatedAt('s1')).toBe(laterTime)
  })

  it('settings blob remains schema-valid after json_set', async () => {
    await runInTransaction([setSwapTargetOp('s1', LOCAL_TARGET, NOW)])
    // readSettings calls storySettingsSchema.parse, which throws if invalid
    expect(() => readSettings('s1')).not.toThrow()
  })

  it('settings blob remains schema-valid after json_remove', async () => {
    await runInTransaction([setSwapTargetOp('s1', LOCAL_TARGET, NOW)])
    await runInTransaction([clearSwapTargetOp('s1', NOW)])
    // readSettings calls storySettingsSchema.parse, which throws if invalid
    expect(() => readSettings('s1')).not.toThrow()
  })

  it('setSettingsKeysOps touches only the named keys', async () => {
    await runInTransaction([setSwapTargetOp('s1', LOCAL_TARGET, NOW)])

    await runInTransaction(setSettingsKeysOps('s1', { classifierCadence: 9 }, NOW + 1000))

    const settings = readSettings('s1')
    expect(settings.classifierCadence).toBe(9)
    expect(settings.embedding_swap_target).toBe('new-model')
    expect(settings.embedding_model_id).toBe('old-model')
    expect(readUpdatedAt('s1')).toBe(NOW + 1000)
  })

  // Key names are interpolated into the SQL text, not bound — this guard makes that safe.
  it('setSettingsKeysOps refuses an off-schema key instead of interpolating it', () => {
    expect(() => setSettingsKeysOps('s1', { "a', json('1')) -- ": 1 } as never, NOW)).toThrow(
      "a', json('1')) -- ",
    )
  })

  // `key in shape` passes for every Object.prototype member.
  it.each(['constructor', 'toString', 'hasOwnProperty'])(
    'setSettingsKeysOps refuses the prototype key %s',
    (key) => {
      expect(() => setSettingsKeysOps('s1', { [key]: 'x' } as never, NOW)).toThrow(key)
    },
  )

  // node:sqlite rejects an undefined-bound value with a parameter TypeError naming no key.
  it('setSettingsKeysOps names the key behind an undefined value', () => {
    expect(() => setSettingsKeysOps('s1', { suggestionCount: undefined }, NOW)).toThrow(
      'suggestionCount',
    )
  })

  it('setSettingsKeysOps emits no op at all for an empty patch', () => {
    // Zero path/value pairs would emit `json_set(settings, )`, a syntax error.
    expect(setSettingsKeysOps('s1', {}, NOW)).toEqual([])
  })
})

describe('embeddingTargetKey / sameEmbeddingTarget', () => {
  it('separates a locally installed model from a provider-served one', () => {
    const local: EmbeddingTarget = { modelId: 'shared-id', backend: 'local' }
    const served: EmbeddingTarget = {
      modelId: 'shared-id',
      backend: 'provider',
      providerId: 'prov1',
    }
    // The whole point: these are two embedders wearing the same name, and any
    // key that collapses them makes one of them unreachable.
    expect(embeddingTargetKey(local)).not.toBe(embeddingTargetKey(served))
    expect(sameEmbeddingTarget(local, served)).toBe(false)
  })

  it('separates the same model served by two different providers', () => {
    const a: EmbeddingTarget = { modelId: 'm', backend: 'provider', providerId: 'prov1' }
    const b: EmbeddingTarget = { modelId: 'm', backend: 'provider', providerId: 'prov2' }
    expect(sameEmbeddingTarget(a, b)).toBe(false)
  })

  it('takes a provider id on a provider target only (checked by tsc)', () => {
    // @ts-expect-error a provider target names the provider serving it
    const unnamed: EmbeddingTarget = { modelId: 'm', backend: 'provider' }
    // @ts-expect-error a local model is the same local model whatever provider sits beside it
    const forked: EmbeddingTarget = { modelId: 'm', backend: 'local', providerId: 'prov1' }
    expect([unnamed, forked]).toHaveLength(2)
  })
})

describe('storyEmbeddingTarget', () => {
  const STORY = { embedding_model_id: 'm' } as const

  it('names a provider story by its provider', () => {
    expect(
      storyEmbeddingTarget({ ...STORY, embeddingBackend: 'provider', embedding_provider_id: 'p1' }),
    ).toEqual({ modelId: 'm', backend: 'provider', providerId: 'p1' })
  })

  it('drops a provider id left beside a local backend', () => {
    const target = storyEmbeddingTarget({
      ...STORY,
      embeddingBackend: 'local',
      embedding_provider_id: 'p1',
    })

    expect(target).toEqual({ modelId: 'm', backend: 'local' })
    expect(target).not.toHaveProperty('providerId')
  })

  it.each([undefined, '', '  '])(
    'names no target for a provider story whose provider id is %j',
    (providerId) => {
      expect(
        storyEmbeddingTarget({
          ...STORY,
          embeddingBackend: 'provider',
          embedding_provider_id: providerId,
        }),
      ).toBeNull()
    },
  )
})
