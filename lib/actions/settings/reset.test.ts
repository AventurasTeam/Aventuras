import { eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest'

import { APP_SETTINGS_DEFAULTS, APP_SETTINGS_SINGLETON_ID, appSettings } from '@/lib/db'
import { createTestDb } from '@/lib/db/__tests__/test-db'
import type { UiLanguage } from '@/lib/i18n'
import { appSettingsStore, rehydrateAppSettings, resetAllStores } from '@/lib/stores'

import { resetAppSettings } from './reset'

let testDb: Awaited<ReturnType<typeof createTestDb>>
const ctx = () => ({ db: testDb.db, runInTransaction: testDb.runInTransaction })

beforeEach(async () => {
  testDb = await createTestDb()
  await testDb.db.insert(appSettings).values({
    id: APP_SETTINGS_SINGLETON_ID,
    ...APP_SETTINGS_DEFAULTS,
    uiLanguage: 'de',
    defaultProviderId: 'p9',
    appearance: { ...APP_SETTINGS_DEFAULTS.appearance, density: 'comfortable' },
    diagnostics: { enabled: true, debug_level_enabled: true },
  })
  expect(await rehydrateAppSettings(testDb.db)).toEqual({ status: 'ok' })
})
afterEach(() => {
  resetAllStores()
})

// Named columns: APP_SETTINGS_DEFAULTS also holds a key with no column, which drizzle drops.
async function storedRow() {
  const [row] = await testDb.db
    .select({
      uiLanguage: appSettings.uiLanguage,
      defaultProviderId: appSettings.defaultProviderId,
      appearance: appSettings.appearance,
      diagnostics: appSettings.diagnostics,
    })
    .from(appSettings)
    .where(eq(appSettings.id, APP_SETTINGS_SINGLETON_ID))
  return row
}

describe('resetAppSettings', () => {
  it('writes the defaults with the OS language it is given, and rehydrates', async () => {
    expect(appSettingsStore.getAppSettings().uiLanguage).toBe('de')

    expect(await resetAppSettings(ctx(), 'en' as UiLanguage)).toEqual({ status: 'ok' })

    expect(await storedRow()).toEqual({
      uiLanguage: 'en',
      defaultProviderId: null,
      appearance: APP_SETTINGS_DEFAULTS.appearance,
      diagnostics: APP_SETTINGS_DEFAULTS.diagnostics,
    })
    const store = appSettingsStore.getAppSettings()
    expect(store.uiLanguage).toBe('en')
    expect(store.defaultProviderId).toBeNull()
    expect(store.appearance.density).toBe('default')
    expect(store.diagnostics).toEqual(APP_SETTINGS_DEFAULTS.diagnostics)
  })

  it('stamps updated_at', async () => {
    vi.spyOn(Date, 'now').mockReturnValue(1_800_000_000_000)
    onTestFinished(() => {
      vi.restoreAllMocks()
    })

    await resetAppSettings(ctx(), 'en' as UiLanguage)

    const [row] = await testDb.db
      .select({ updatedAt: appSettings.updatedAt })
      .from(appSettings)
      .where(eq(appSettings.id, APP_SETTINGS_SINGLETON_ID))
    expect(row?.updatedAt).toBe(1_800_000_000_000)
  })

  // Through SQL: `.set()` drops a key the defaults lack, so only the column shows it was written.
  it('puts the lore cap back to 3, in the column and in the store', async () => {
    const columnCap = () =>
      testDb.sqlite.prepare('SELECT close_lore_create_cap AS cap FROM app_settings').get()
    testDb.sqlite.exec('UPDATE app_settings SET close_lore_create_cap = 0')
    expect(await rehydrateAppSettings(testDb.db)).toEqual({ status: 'ok' })
    expect(columnCap()).toEqual({ cap: 0 })
    expect(appSettingsStore.getAppSettings().closeLoreCreateCap).toBe(0)

    expect(await resetAppSettings(ctx(), 'en' as UiLanguage)).toEqual({ status: 'ok' })

    expect(columnCap()).toEqual({ cap: 3 })
    expect(appSettingsStore.getAppSettings().closeLoreCreateCap).toBe(3)
  })

  // The defaults hold English, so only another language shows the argument is written.
  it('writes the language it is given, not the defaults’ English', async () => {
    expect(await resetAppSettings(ctx(), 'xx' as UiLanguage)).toEqual({ status: 'ok' })
    expect((await storedRow()).uiLanguage).toBe('xx')
    expect(appSettingsStore.getAppSettings().uiLanguage).toBe('xx')
  })
})
