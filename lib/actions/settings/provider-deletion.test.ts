import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import {
  APP_SETTINGS_DEFAULTS,
  APP_SETTINGS_SINGLETON_ID,
  appSettings,
  type DbCtx,
  type ModelProfile,
  type ProviderInstance,
  type SqlOp,
} from '@/lib/db'
import { createTestDb } from '@/lib/db/__tests__/test-db'
import { appSettingsStore, rehydrateAppSettings, resetAllStores } from '@/lib/stores'

import { deleteProvider, inspectProviderDeletion } from './provider-deletion'

const TARGET: ProviderInstance = {
  id: 'prov_target',
  type: 'openai-compatible',
  displayName: 'Target',
  apiKey: 'sk-target-key',
  endpoint: 'http://target.test/v1',
  favoriteModelIds: [],
}
const OTHER: ProviderInstance = {
  id: 'prov_other',
  type: 'openai-compatible',
  displayName: 'Other',
  apiKey: 'sk-other-key',
  endpoint: 'http://other.test/v1',
  favoriteModelIds: [],
}
const NARRATIVE: ModelProfile = {
  id: 'prof_narrative',
  kind: 'narrative',
  name: 'Narrative',
  modelRef: { providerId: TARGET.id, modelId: 'm-narrative' },
}
const ON_TARGET: ModelProfile = {
  id: 'prof_on-target',
  kind: 'agent',
  name: 'On target',
  modelRef: { providerId: TARGET.id, modelId: 'm-fast' },
}
const ON_OTHER: ModelProfile = {
  id: 'prof_on-other',
  kind: 'agent',
  name: 'On other',
  modelRef: { providerId: OTHER.id, modelId: 'm-other' },
}
const UNSET: ModelProfile = { id: 'prof_unset', kind: 'agent', name: 'Unset' }

let t: Awaited<ReturnType<typeof createTestDb>>
const ctx = (): DbCtx => ({ db: t.db, runInTransaction: t.runInTransaction })

beforeEach(async () => {
  t = await createTestDb()
  await t.db.insert(appSettings).values({
    id: APP_SETTINGS_SINGLETON_ID,
    ...APP_SETTINGS_DEFAULTS,
    providers: [OTHER, TARGET],
    profiles: [NARRATIVE, ON_TARGET, ON_OTHER, UNSET],
    assignments: { classifier: ON_TARGET.id, suggestion: ON_OTHER.id },
    defaultProviderId: OTHER.id,
  })
  expect(await rehydrateAppSettings(t.db)).toEqual({ status: 'ok' })
})
afterEach(() => {
  resetAllStores()
})

type StorySeed = {
  id: string
  title?: string
  status?: 'draft' | 'active' | 'archived'
  /** A string is stored as written, so a malformed blob can be seeded; null stores no settings. */
  settings: unknown
  lastOpenedAt?: number | null
  updatedAt?: number
}

function insertStory(story: StorySeed): void {
  const settings =
    story.settings === null
      ? null
      : typeof story.settings === 'string'
        ? story.settings
        : JSON.stringify(story.settings)
  t.sqlite
    .prepare(
      `INSERT INTO stories (id, title, status, settings, last_opened_at, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, 0, ?)`,
    )
    .run(
      story.id,
      story.title ?? story.id,
      story.status ?? 'active',
      settings,
      story.lastOpenedAt ?? null,
      story.updatedAt ?? 0,
    )
}

const embeddingThrough = (providerId: string) => ({
  embeddingBackend: 'provider',
  embedding_provider_id: providerId,
})
const overrideOn = (providerId: string) => ({ providerId, modelId: 'm-override', temperature: 0.4 })
const overriding = (slot: string, providerId: string) => ({
  models: { [slot]: overrideOn(providerId) },
})

function pointDefaultAt(providerId: string): void {
  t.sqlite.prepare('UPDATE app_settings SET default_provider_id = ?').run(providerId)
}

function pointAppEmbedderAt(providerId: string, backend: 'provider' | 'local' | undefined): void {
  const defaults = {
    ...APP_SETTINGS_DEFAULTS.defaultStorySettings,
    ...(backend === undefined ? {} : { embeddingBackend: backend }),
  }
  t.sqlite
    .prepare('UPDATE app_settings SET embedding_provider_id = ?, default_story_settings = ?')
    .run(providerId, JSON.stringify(defaults))
}

function settingsRow(): Record<string, unknown> {
  return {
    ...t.sqlite.prepare('SELECT * FROM app_settings WHERE id = ?').get(APP_SETTINGS_SINGLETON_ID),
  }
}

function storedProviderIds(): string[] {
  return (JSON.parse(String(settingsRow().providers)) as { id: string }[]).map((p) => p.id)
}

function storyRows(): unknown[] {
  return t.sqlite.prepare('SELECT id, title, status, settings FROM stories ORDER BY id').all()
}

// app-settings.md → Provider menu (⋯) and data-model.md → App settings storage.
describe('inspectProviderDeletion', () => {
  it('reads an id no stored provider has as missing', async () => {
    expect(await inspectProviderDeletion('prov_gone', t.db)).toEqual({ status: 'missing' })
  })

  it('blocks on the default provider alone', async () => {
    pointDefaultAt(TARGET.id)

    expect(await inspectProviderDeletion(TARGET.id, t.db)).toEqual({
      status: 'blocked',
      blockers: { isDefault: true, appEmbedder: false, stories: [] },
    })
  })

  it("blocks on the app's embedder while the default backend is provider", async () => {
    pointAppEmbedderAt(TARGET.id, 'provider')

    expect(await inspectProviderDeletion(TARGET.id, t.db)).toEqual({
      status: 'blocked',
      blockers: { isDefault: false, appEmbedder: true, stories: [] },
    })
  })

  // The stored defaults are partial: an absent backend reads as the code default, local.
  it.each([
    ['local', 'local'],
    ['absent', undefined],
  ] as const)(
    "doesn't block on the app's embedder while the default backend is %s",
    async (_label, backend) => {
      pointAppEmbedderAt(TARGET.id, backend)

      expect(await inspectProviderDeletion(TARGET.id, t.db)).toEqual({
        status: 'clear',
        impact: { profileIds: ['prof_narrative', 'prof_on-target'], stories: [] },
      })
    },
  )

  it('blocks on each active and archived story embedding through it, in scan order, titles raw', async () => {
    insertStory({
      id: 'story_archived',
      title: '   ',
      status: 'archived',
      settings: embeddingThrough(TARGET.id),
      updatedAt: 100,
    })
    insertStory({
      id: 'story_active',
      title: 'The Long Road',
      settings: embeddingThrough(TARGET.id),
      lastOpenedAt: 300,
      updatedAt: 50,
    })

    expect(await inspectProviderDeletion(TARGET.id, t.db)).toEqual({
      status: 'blocked',
      blockers: {
        isDefault: false,
        appEmbedder: false,
        stories: [
          { id: 'story_active', title: 'The Long Road' },
          { id: 'story_archived', title: '   ' },
        ],
      },
    })
  })

  it("doesn't block on a draft story, a swap marker alone, a local backend or another provider", async () => {
    insertStory({ id: 'story_draft', status: 'draft', settings: embeddingThrough(TARGET.id) })
    insertStory({
      id: 'story_swapping',
      settings: {
        embeddingBackend: 'local',
        embedding_model_id: 'Xenova/all-MiniLM-L6-v2',
        embedding_swap_target: 'text-embedding-3-small',
        embedding_swap_backend: 'provider',
        embedding_swap_provider_id: TARGET.id,
      },
    })
    insertStory({
      id: 'story_local',
      settings: { embeddingBackend: 'local', embedding_provider_id: TARGET.id },
    })
    insertStory({ id: 'story_elsewhere', settings: embeddingThrough(OTHER.id) })

    expect(await inspectProviderDeletion(TARGET.id, t.db)).toEqual({
      status: 'clear',
      impact: { profileIds: ['prof_narrative', 'prof_on-target'], stories: [] },
    })
  })

  it('lists every blocker that holds', async () => {
    pointDefaultAt(TARGET.id)
    pointAppEmbedderAt(TARGET.id, 'provider')
    insertStory({ id: 'story_1', title: 'One', settings: embeddingThrough(TARGET.id) })

    expect(await inspectProviderDeletion(TARGET.id, t.db)).toEqual({
      status: 'blocked',
      blockers: {
        isDefault: true,
        appEmbedder: true,
        stories: [{ id: 'story_1', title: 'One' }],
      },
    })
  })

  // Plain property guards, so one key of the wrong shape can't hide a blocker.
  it('blocks on a story whose other keys are the wrong shape', async () => {
    insertStory({
      id: 'story_odd',
      title: 'Odd',
      settings: { ...embeddingThrough(TARGET.id), classifierCadence: 'often', models: 'none' },
    })

    expect(await inspectProviderDeletion(TARGET.id, t.db)).toEqual({
      status: 'blocked',
      blockers: {
        isDefault: false,
        appEmbedder: false,
        stories: [{ id: 'story_odd', title: 'Odd' }],
      },
    })
  })

  it('lists each story overriding a slot on it once, in scan order, a translation override counting', async () => {
    // Inserted out of order: only the scan's ORDER BY puts them in a, b, d, c, e, f. c and d tie on
    // recency and updatedAt breaks it against their id order; e and f tie on both, so id decides.
    insertStory({
      id: 'story_f',
      settings: overriding('narrative', TARGET.id),
      lastOpenedAt: 100,
      updatedAt: 100,
    })
    insertStory({
      id: 'story_d',
      settings: { models: { narrative: overrideOn(TARGET.id), classifier: overrideOn(TARGET.id) } },
      lastOpenedAt: 200,
      updatedAt: 400,
    })
    insertStory({
      id: 'story_b',
      settings: overriding('translation', TARGET.id),
      lastOpenedAt: null,
      updatedAt: 250,
    })
    insertStory({
      id: 'story_e',
      settings: overriding('retrieval', TARGET.id),
      lastOpenedAt: 100,
      updatedAt: 100,
    })
    insertStory({
      id: 'story_a',
      settings: overriding('lore-mgmt', TARGET.id),
      lastOpenedAt: 300,
      updatedAt: 100,
    })
    insertStory({
      id: 'story_c',
      settings: overriding('suggestion', TARGET.id),
      lastOpenedAt: 200,
      updatedAt: 150,
    })
    insertStory({
      id: 'story_on-other',
      settings: overriding('narrative', OTHER.id),
      lastOpenedAt: 500,
      updatedAt: 500,
    })
    insertStory({
      id: 'story_draft',
      status: 'draft',
      settings: overriding('narrative', TARGET.id),
      lastOpenedAt: 600,
      updatedAt: 600,
    })
    insertStory({ id: 'story_null', settings: null, lastOpenedAt: 700, updatedAt: 700 })
    insertStory({
      id: 'story_global-agent',
      settings: overriding('wizard-assist', TARGET.id),
      lastOpenedAt: 800,
      updatedAt: 800,
    })

    expect(await inspectProviderDeletion(TARGET.id, t.db)).toEqual({
      status: 'clear',
      impact: {
        profileIds: ['prof_narrative', 'prof_on-target'],
        stories: [
          { id: 'story_a', title: 'story_a' },
          { id: 'story_b', title: 'story_b' },
          { id: 'story_d', title: 'story_d' },
          { id: 'story_c', title: 'story_c' },
          { id: 'story_e', title: 'story_e' },
          { id: 'story_f', title: 'story_f' },
        ],
      },
    })
  })

  // A blob of the wrong shape reads as nothing, and the scan goes on past it.
  it('reads malformed or wrong-shaped settings as no blocker and no override, without throwing', async () => {
    const wrong: [string, unknown][] = [
      ['story_malformed', '{"embeddingBackend":"provider","embedding_provider_id":"prov_target"'],
      ['story_array', '[]'],
      ['story_string', '"x"'],
      ['story_json-null', 'null'],
      ['story_models-array', { models: [] }],
      ['story_models-null', { models: null }],
      ['story_slot-string', { models: { narrative: 'x' } }],
      ['story_no-provider', { models: { narrative: { modelId: 'm-1' } } }],
      ['story_backend-number', { embeddingBackend: 5, embedding_provider_id: TARGET.id }],
    ]
    wrong.forEach(([id, settings], index) => insertStory({ id, settings, updatedAt: 100 + index }))
    insertStory({ id: 'story_valid', settings: overriding('narrative', TARGET.id), updatedAt: 1 })

    expect(await inspectProviderDeletion(TARGET.id, t.db)).toEqual({
      status: 'clear',
      impact: {
        profileIds: ['prof_narrative', 'prof_on-target'],
        stories: [{ id: 'story_valid', title: 'story_valid' }],
      },
    })
  })
})

describe('deleteProvider', () => {
  it('removes only the provider, leaving every other column and every story byte-identical', async () => {
    insertStory({ id: 'story_overrides', settings: overriding('narrative', TARGET.id) })
    insertStory({
      id: 'story_swapping',
      settings: { embeddingBackend: 'local', embedding_swap_provider_id: TARGET.id },
    })
    const {
      providers: _providersBefore,
      updated_at: _updatedBefore,
      ...columnsBefore
    } = settingsRow()
    const storiesBefore = storyRows()

    expect(await deleteProvider(TARGET.id, ctx())).toEqual({ status: 'deleted' })

    // updated_at is the write's own stamp.
    const { providers, updated_at: _updatedAt, ...columns } = settingsRow()
    expect(JSON.parse(String(providers))).toEqual([OTHER])
    expect(columns).toEqual(columnsBefore)
    expect(storyRows()).toEqual(storiesBefore)
    expect(appSettingsStore.getAppSettings().providers.map((p) => p.id)).toEqual(['prov_other'])
  })

  it('returns missing for a provider the row no longer holds, writing nothing, and re-reads the store', async () => {
    t.sqlite.exec(`UPDATE app_settings SET providers = json_remove(providers, '$[1]')`)
    expect(appSettingsStore.getAppSettings().providers.map((p) => p.id)).toEqual([
      'prov_other',
      'prov_target',
    ])
    const runInTransaction = vi.fn((ops: SqlOp[]) => t.runInTransaction(ops))

    expect(await deleteProvider(TARGET.id, { db: t.db, runInTransaction })).toEqual({
      status: 'missing',
    })

    expect(runInTransaction).not.toHaveBeenCalled()
    expect(appSettingsStore.getAppSettings().providers.map((p) => p.id)).toEqual(['prov_other'])
  })

  // C2: the provider is gone either way, so a store that can't follow is stale, not a quiet close.
  it('throws AppSettingsStaleStoreError for a missing provider whose re-read fails', async () => {
    t.sqlite.exec(`UPDATE app_settings SET providers = json_remove(providers, '$[1]')`)
    t.sqlite.exec(`UPDATE app_settings SET appearance = json('{"density":"x"}')`)
    const before = settingsRow()
    const runInTransaction = vi.fn((ops: SqlOp[]) => t.runInTransaction(ops))

    await expect(deleteProvider(TARGET.id, { db: t.db, runInTransaction })).rejects.toHaveProperty(
      'name',
      'AppSettingsStaleStoreError',
    )

    expect(runInTransaction).not.toHaveBeenCalled()
    expect(settingsRow()).toEqual(before)
  })

  it('returns the blockers and writes nothing while one holds', async () => {
    pointDefaultAt(TARGET.id)
    insertStory({ id: 'story_1', title: 'One', settings: embeddingThrough(TARGET.id) })
    const before = settingsRow()
    const runInTransaction = vi.fn((ops: SqlOp[]) => t.runInTransaction(ops))

    expect(await deleteProvider(TARGET.id, { db: t.db, runInTransaction })).toEqual({
      status: 'blocked',
      blockers: { isDefault: true, appEmbedder: false, stories: [{ id: 'story_1', title: 'One' }] },
    })

    expect(runInTransaction).not.toHaveBeenCalled()
    expect(settingsRow()).toEqual(before)
  })

  // Criterion 27: the inspection's reads are awaited, so a blocker can land between them and the
  // batch. The racing ctx writes it inside runInTransaction, before the batch runs.
  describe('a blocker written after its own inspection', () => {
    function racing(write: () => void): { ctx: DbCtx; raced: () => Record<string, unknown> } {
      let raced: Record<string, unknown> = {}
      return {
        ctx: {
          db: t.db,
          runInTransaction: async (ops) => {
            write()
            raced = settingsRow()
            await t.runInTransaction(ops)
          },
        },
        raced: () => raced,
      }
    }

    it.each([
      [
        'a story committed onto the provider',
        () => {
          insertStory({
            id: 'story_racing',
            title: 'Racing',
            settings: embeddingThrough(TARGET.id),
          })
        },
        {
          isDefault: false,
          appEmbedder: false,
          stories: [{ id: 'story_racing', title: 'Racing' }],
        },
      ],
      [
        'the default moved onto the provider',
        () => {
          pointDefaultAt(TARGET.id)
        },
        { isDefault: true, appEmbedder: false, stories: [] },
      ],
      [
        "the app's embedder moved onto the provider",
        () => {
          pointAppEmbedderAt(TARGET.id, 'provider')
        },
        { isDefault: false, appEmbedder: true, stories: [] },
      ],
    ])('returns blocked with the row unchanged after %s', async (_label, write, blockers) => {
      const race = racing(write)

      expect(await deleteProvider(TARGET.id, race.ctx)).toEqual({ status: 'blocked', blockers })

      expect(Object.keys(race.raced()).length).toBeGreaterThan(0)
      expect(storedProviderIds()).toEqual(['prov_other', 'prov_target'])
      expect(settingsRow()).toEqual(race.raced())
    })

    // The guard reads the blockers by the inspection's rules, so it refuses no more than they do.
    it.each([
      [
        "the app's embedder named with no backend key",
        () => {
          pointAppEmbedderAt(TARGET.id, undefined)
        },
      ],
      [
        "the app's embedder moved onto another provider",
        () => {
          pointAppEmbedderAt(OTHER.id, 'provider')
        },
      ],
      [
        'a story embedding through another provider',
        () => {
          insertStory({ id: 'story_elsewhere', settings: embeddingThrough(OTHER.id) })
        },
      ],
      [
        'a local story with the provider id left over',
        () => {
          insertStory({
            id: 'story_local',
            settings: { embeddingBackend: 'local', embedding_provider_id: TARGET.id },
          })
        },
      ],
      [
        'a draft story embedding through it',
        () => {
          insertStory({ id: 'story_draft', status: 'draft', settings: embeddingThrough(TARGET.id) })
        },
      ],
      [
        'a story whose swap marker alone names it',
        () => {
          insertStory({
            id: 'story_swap',
            settings: { embeddingBackend: 'local', embedding_swap_provider_id: TARGET.id },
          })
        },
      ],
      [
        'a story whose settings are malformed',
        () => {
          insertStory({
            id: 'story_bad',
            settings: '{"embeddingBackend":"provider","embedding_provider_id":"prov_target"',
          })
        },
      ],
    ])('deletes when the racing write is %s, which blocks nothing', async (_label, write) => {
      expect(await deleteProvider(TARGET.id, racing(write).ctx)).toEqual({ status: 'deleted' })

      expect(storedProviderIds()).toEqual(['prov_other'])
    })
  })

  it('rethrows a batch that fails while no blocker holds', async () => {
    const before = settingsRow()
    const failing: DbCtx = {
      db: t.db,
      runInTransaction: () => Promise.reject(new Error('disk I/O error')),
    }

    await expect(deleteProvider(TARGET.id, failing)).rejects.toThrow('disk I/O error')

    expect(settingsRow()).toEqual(before)
  })

  it("rethrows the batch's own error when the inspection after it fails too", async () => {
    const failing: DbCtx = {
      db: t.db,
      runInTransaction: () => {
        t.sqlite.exec('ALTER TABLE stories RENAME TO stories_gone')
        return Promise.reject(new Error('disk I/O error'))
      },
    }

    await expect(deleteProvider(TARGET.id, failing)).rejects.toThrow('disk I/O error')
  })

  it('throws AppSettingsStaleStoreError when the re-read fails after the provider is gone', async () => {
    // The schema rejects this density, so the store's re-read fails while the delete lands.
    t.sqlite.exec(`UPDATE app_settings SET appearance = json('{"density":"x"}')`)

    await expect(deleteProvider(TARGET.id, ctx())).rejects.toHaveProperty(
      'name',
      'AppSettingsStaleStoreError',
    )

    expect(storedProviderIds()).toEqual(['prov_other'])
  })
})
