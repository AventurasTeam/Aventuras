import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { appSettings, appSettingsConfigSchema, type StorySettings } from '@/lib/db'
import { appSettingsStore, resetAllStores } from '@/lib/stores'

import { seedSettings } from './__tests__/settings-fixtures'
import { commitAppSettingsOps, type AppSettingsOp } from './commit-ops'
import {
  DEFAULT_STORY_SETTINGS_KEYS,
  planStoryDefaultsOp,
  type DefaultStorySettingsPatch,
  type StoryDefaultsOp,
} from './story-defaults'

// Three keys with other writers or none, beside two a patch may change.
const STORED: Partial<StorySettings> = {
  activePackId: 'pack_custom',
  embeddingBackend: 'provider',
  effectiveDim: 512,
  chapterTokenThreshold: 8000,
  protectedBuffer: 4,
}
const BUDGETS = { entities: 1000, lore: 10, happenings: 900, threads: 300, chapters: 200 }

let settings: Awaited<ReturnType<typeof seedSettings>>

beforeEach(async () => {
  settings = await seedSettings({ defaultStorySettings: STORED })
})
afterEach(() => {
  resetAllStores()
})

const commit = (...ops: AppSettingsOp[]): Promise<void> => commitAppSettingsOps(ops, settings.ctx)
const patchOp = (patch: DefaultStorySettingsPatch): StoryDefaultsOp => ({
  kind: 'patch-default-story-settings',
  patch,
})
const storedDefaults = (): unknown =>
  JSON.parse(settings.row().default_story_settings as string) as unknown

describe('the keys a default story settings patch may touch', () => {
  it('are the Memory knobs and the Composer preferences, fifteen in all', () => {
    expect(Object.keys(DEFAULT_STORY_SETTINGS_KEYS).sort()).toEqual([
      'chapterAutoClose',
      'chapterTokenThreshold',
      'classifierCadence',
      'classifierContextEntries',
      'classifierMentionedPlaces',
      'composerModesEnabled',
      'composerWrapPov',
      'fullChapterInBuffer',
      'keywordRetrieval',
      'partialChapterBuffer',
      'piggybackMode',
      'protectedBuffer',
      'retrievalBudgets',
      'suggestionCount',
      'suggestionsEnabled',
    ])
  })

  it.each([
    'embeddingBackend',
    'embedding_model_id',
    'embedding_provider_id',
    'effectiveDim',
    'embedding_swap_target',
    'embedding_swap_backend',
    'embedding_swap_provider_id',
    'embedding_swap_source_dim',
    'embedding_swap_target_dim',
    'embedding_upgrade_declined',
    'probe_mode_active',
    'models',
    'activePackId',
    'packVariables',
    'translation',
    'suggestionCategories',
  ])('leave out %s', (key) => {
    expect(Object.keys(DEFAULT_STORY_SETTINGS_KEYS)).not.toContain(key)
  })
})

describe('patch-default-story-settings', () => {
  it('sets and removes keys in one transaction and one re-read, every other key as it was', async () => {
    const select = vi.spyOn(settings.ctx.db, 'select')

    await commit(
      patchOp({
        set: { classifierCadence: 7, retrievalBudgets: BUDGETS },
        remove: ['chapterTokenThreshold'],
      }),
    )

    expect(settings.runInTransaction).toHaveBeenCalledTimes(1)
    expect(select).toHaveBeenCalledTimes(1)
    expect(storedDefaults()).toStrictEqual({
      activePackId: 'pack_custom',
      embeddingBackend: 'provider',
      effectiveDim: 512,
      protectedBuffer: 4,
      classifierCadence: 7,
      retrievalBudgets: { entities: 1000, lore: 10, happenings: 900, threads: 300, chapters: 200 },
    })
    const [row] = await settings.ctx.db.select().from(appSettings)
    expect(appSettingsStore.getAppSettings()).toEqual({
      ...appSettingsConfigSchema.parse(row),
      diagnostics: row.diagnostics,
    })
  })

  it("writes its own keys alone, so a card's write since the store was read survives", async () => {
    settings.sqlite.exec(
      `UPDATE app_settings
       SET default_story_settings = json_remove(default_story_settings, '$.effectiveDim')`,
    )
    expect(appSettingsStore.getAppSettings().defaultStorySettings.effectiveDim).toBe(512)

    await commit(patchOp({ set: { piggybackMode: 'on' }, remove: ['protectedBuffer'] }))

    const expected = {
      activePackId: 'pack_custom',
      embeddingBackend: 'provider',
      chapterTokenThreshold: 8000,
      piggybackMode: 'on',
    }
    expect(storedDefaults()).toStrictEqual(expected)
    expect(appSettingsStore.getAppSettings().defaultStorySettings).toStrictEqual(expected)
  })

  // Typed as `never` where the patch type refuses it: what a cast would let through.
  it.each<[string, DefaultStorySettingsPatch, string]>([
    [
      'sets effectiveDim',
      { set: { effectiveDim: 384 } } as never,
      `A story defaults patch can't touch "effectiveDim"`,
    ],
    [
      'sets embeddingBackend',
      { set: { embeddingBackend: 'local' } } as never,
      `A story defaults patch can't touch "embeddingBackend"`,
    ],
    [
      'removes effectiveDim',
      { remove: ['effectiveDim'] } as never,
      `A story defaults patch can't touch "effectiveDim"`,
    ],
    [
      'sets a key story settings lack',
      { set: { chapterCadence: 3 } } as never,
      `A story defaults patch can't touch "chapterCadence"`,
    ],
    [
      'removes a key every object inherits',
      { remove: ['toString'] } as never,
      `A story defaults patch can't touch "toString"`,
    ],
    [
      'sets and removes one key',
      { set: { classifierCadence: 7 }, remove: ['classifierCadence'] },
      'A story defaults patch both sets and removes "classifierCadence"',
    ],
    ['sets a cadence of 0', { set: { classifierCadence: 0 } }, 'classifierCadence'],
    [
      'sets part of a budget group',
      { set: { retrievalBudgets: { lore: 10 } } } as never,
      'retrievalBudgets',
    ],
  ])(
    'refuses a patch that %s before any SQL, the row byte-identical',
    async (_label, patch, message) => {
      const before = settings.row()

      await expect(commit(patchOp(patch))).rejects.toThrow(message)

      expect(settings.runInTransaction).not.toHaveBeenCalled()
      expect(settings.row()).toEqual(before)
    },
  )

  it('writes nothing of a list one of whose ops is refused', async () => {
    const before = settings.row()

    await expect(
      commit(
        patchOp({ set: { classifierCadence: 7 } }),
        patchOp({ set: { partialChapterBuffer: 0 } }),
      ),
    ).rejects.toThrow('partialChapterBuffer')

    expect(settings.runInTransaction).not.toHaveBeenCalled()
    expect(settings.row()).toEqual(before)
  })

  it('leaves a key set to undefined as it is', async () => {
    await commit(patchOp({ set: { protectedBuffer: undefined, piggybackMode: 'on' } }))

    expect(storedDefaults()).toStrictEqual({ ...STORED, piggybackMode: 'on' })
  })

  it('writes the values as parsed, a key the schema lacks dropped', async () => {
    const typed = { ...BUDGETS, total: 2410 }

    await commit(patchOp({ set: { retrievalBudgets: typed } }))

    expect(storedDefaults()).toStrictEqual({ ...STORED, retrievalBudgets: BUDGETS })
  })

  it('writes the column as it is for an empty patch', async () => {
    const before = settings.row().default_story_settings

    await commit(patchOp({}))

    expect(settings.runInTransaction).toHaveBeenCalledTimes(1)
    expect(settings.row().default_story_settings).toBe(before)
  })

  it('applies its ops in list order', async () => {
    await commit(
      patchOp({ set: { classifierCadence: 7 } }),
      patchOp({ set: { protectedBuffer: 9 }, remove: ['classifierCadence'] }),
      patchOp({ set: { protectedBuffer: 2 } }),
    )

    expect(storedDefaults()).toStrictEqual({ ...STORED, protectedBuffer: 2 })
  })

  it('plans each op over what the one before it left, the store untouched', () => {
    const held = appSettingsStore.getAppSettings()

    const first = planStoryDefaultsOp(held, patchOp({ set: { classifierCadence: 7 } }))
    const second = planStoryDefaultsOp(first.held, patchOp({ remove: ['protectedBuffer'] }))

    expect(second.planned).toEqual({
      kind: 'patch-default-story-settings',
      set: {},
      remove: ['protectedBuffer'],
    })
    expect(second.held.defaultStorySettings).toStrictEqual({
      activePackId: 'pack_custom',
      embeddingBackend: 'provider',
      effectiveDim: 512,
      chapterTokenThreshold: 8000,
      classifierCadence: 7,
    })
    expect(appSettingsStore.getAppSettings().defaultStorySettings).toStrictEqual(STORED)
  })
})
