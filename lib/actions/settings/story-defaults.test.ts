import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ZodError } from 'zod'

import {
  APP_SETTINGS_DEFAULTS,
  appSettings,
  appSettingsConfigSchema,
  buildStorySettings,
  DEFAULT_SUGGESTION_CATEGORIES,
  type StoryMode,
  type StorySettings,
  type SuggestionCategory,
} from '@/lib/db'
import type { UiLanguage } from '@/lib/i18n'
import { appSettingsStore, resetAllStores } from '@/lib/stores'

import { seedSettings } from './__tests__/settings-fixtures'
import { commitAppSettingsOps, type AppSettingsOp } from './commit-ops'
import { resetAppSettings } from './reset'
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

const SCHEME: SuggestionCategory = {
  id: 'cat_scheme',
  label: 'Scheme',
  promptHint: 'The lead lays a plan.',
  color: 'indigo',
  enabled: true,
  order: 0,
}
const paletteOp = (mode: StoryMode, categories: SuggestionCategory[]): StoryDefaultsOp => ({
  kind: 'set-default-suggestion-categories',
  mode,
  categories,
})
const capOp = (value: number): StoryDefaultsOp => ({ kind: 'set-lore-create-cap', value })
const storedPalettes = () =>
  JSON.parse(settings.row().default_suggestion_categories as string) as Record<
    StoryMode,
    SuggestionCategory[]
  >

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

describe('set-default-suggestion-categories', () => {
  it("replaces one mode's list whole, the other as the row holds it since the store was read", async () => {
    settings.sqlite.exec(
      `UPDATE app_settings SET default_suggestion_categories =
         json_set(default_suggestion_categories, '$.creative[0].label', 'Beat')`,
    )

    await commit(paletteOp('adventure', [SCHEME]))

    const stored = storedPalettes()
    expect(stored.adventure).toStrictEqual([SCHEME])
    expect(stored.creative.map(({ label }) => label)).toEqual([
      'Beat',
      'Dialogue',
      'Revelation',
      'Twist',
    ])
    expect(appSettingsStore.getAppSettings().defaultSuggestionCategories).toEqual(stored)
  })

  it('stores an empty list, which a new story of the mode reads as not configured', async () => {
    await commit(paletteOp('adventure', []))

    expect(storedPalettes().adventure).toEqual([])
    expect(
      buildStorySettings('adventure', appSettingsStore.getAppSettings()).suggestionCategories,
    ).toEqual(DEFAULT_SUGGESTION_CATEGORIES.adventure)
  })

  it('sets both modes in one commit', async () => {
    await commit(paletteOp('adventure', [SCHEME]), paletteOp('creative', []))

    expect(storedPalettes()).toStrictEqual({ adventure: [SCHEME], creative: [] })
  })

  it('writes the rows as parsed, a key the schema lacks dropped', async () => {
    const draftRow = { ...SCHEME, rowKey: 'row-1' }

    await commit(paletteOp('creative', [draftRow]))

    expect(storedPalettes().creative).toStrictEqual([SCHEME])
  })

  it.each<[string, StoryDefaultsOp, string]>([
    ['a mode no story has', paletteOp('horror' as never, []), 'No story mode "horror"'],
    [
      'a row the schema rejects',
      paletteOp('adventure', [{ ...SCHEME, order: 'first' } as never]),
      '"order"',
    ],
  ])('refuses %s before any SQL, the row byte-identical', async (_label, op, message) => {
    const before = settings.row()

    await expect(commit(op)).rejects.toThrow(message)

    expect(settings.runInTransaction).not.toHaveBeenCalled()
    expect(settings.row()).toEqual(before)
  })
})

describe('set-lore-create-cap', () => {
  // Read in SQL: drizzle drops a key it has no column for, and the store would still parse.
  it.each([0, 20])('stores a cap of %s, in the column and in the store', async (value) => {
    await commit(capOp(value))

    expect(settings.row().close_lore_create_cap).toBe(value)
    expect(appSettingsStore.getAppSettings().closeLoreCreateCap).toBe(value)
  })

  it.each([-1, 21, 2.5])(
    'refuses a cap of %s before any SQL, the row byte-identical',
    async (value) => {
      const before = settings.row()

      await expect(commit(capOp(value))).rejects.toThrow(ZodError)

      expect(settings.runInTransaction).not.toHaveBeenCalled()
      expect(settings.row()).toEqual(before)
    },
  )
})

describe('the three together', () => {
  it('land in one transaction, and the recovery reset puts each back', async () => {
    await commit(
      patchOp({ set: { classifierCadence: 7 } }),
      paletteOp('adventure', [SCHEME]),
      paletteOp('creative', []),
      capOp(0),
    )
    expect(settings.runInTransaction).toHaveBeenCalledTimes(1)
    expect(storedDefaults()).toStrictEqual({ ...STORED, classifierCadence: 7 })
    expect(storedPalettes()).toStrictEqual({ adventure: [SCHEME], creative: [] })
    expect(settings.row().close_lore_create_cap).toBe(0)

    expect(await resetAppSettings(settings.ctx, 'en' as UiLanguage)).toEqual({ status: 'ok' })

    expect(storedDefaults()).toEqual(APP_SETTINGS_DEFAULTS.defaultStorySettings)
    expect(storedPalettes()).toEqual(DEFAULT_SUGGESTION_CATEGORIES)
    expect(settings.row().close_lore_create_cap).toBe(3)
  })
})
