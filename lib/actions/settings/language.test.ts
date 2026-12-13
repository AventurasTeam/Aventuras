import { eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { APP_SETTINGS_DEFAULTS, APP_SETTINGS_SINGLETON_ID, appSettings } from '@/lib/db'
import { createTestDb } from '@/lib/db/__tests__/test-db'
import { __addTestUiLanguage, __resetUiLanguages, appliedUiLanguage, i18n } from '@/lib/i18n'
import { appSettingsStore, rehydrateAppSettings, resetAllStores } from '@/lib/stores'

import { setUiLanguage } from './language'

let db: Awaited<ReturnType<typeof createTestDb>>['db']
let runInTransaction: Awaited<ReturnType<typeof createTestDb>>['runInTransaction']

// Not 'en', so a write of the shipped language shows in the row.
const SEEDED = 'zz'

beforeEach(async () => {
  ;({ db, runInTransaction } = await createTestDb())
  await db
    .insert(appSettings)
    .values({ id: APP_SETTINGS_SINGLETON_ID, ...APP_SETTINGS_DEFAULTS, uiLanguage: SEEDED })
  expect(await rehydrateAppSettings(db)).toEqual({ status: 'ok' })
})
afterEach(() => {
  resetAllStores()
  __resetUiLanguages()
})

async function rowUiLanguage(): Promise<string | null | undefined> {
  const [row] = await db
    .select({ uiLanguage: appSettings.uiLanguage })
    .from(appSettings)
    .where(eq(appSettings.id, APP_SETTINGS_SINGLETON_ID))
  return row?.uiLanguage
}

const storeUiLanguage = () => appSettingsStore.getAppSettings().uiLanguage

describe('setUiLanguage', () => {
  it('writes a bundled code to the row and re-reads the store', async () => {
    expect(storeUiLanguage()).toBe(SEEDED)

    await setUiLanguage('en', { db, runInTransaction })

    expect(await rowUiLanguage()).toBe('en')
    expect(storeUiLanguage()).toBe('en')
  })

  it('refuses a code no bundle has before any write, leaving the row and the store', async () => {
    await setUiLanguage('en', { db, runInTransaction })
    const ctx = { db, runInTransaction: vi.fn(runInTransaction) }

    await expect(setUiLanguage('zz', ctx)).rejects.toThrow(
      'setUiLanguage: not a bundled language: zz',
    )

    expect(ctx.runInTransaction).not.toHaveBeenCalled()
    expect(await rowUiLanguage()).toBe('en')
    expect(storeUiLanguage()).toBe('en')
  })

  it('stores the language without applying it: the app switches at the next start', async () => {
    __addTestUiLanguage('de', { common: { languageName: 'Deutsch' } })

    await setUiLanguage('de', { db, runInTransaction })

    expect(await rowUiLanguage()).toBe('de')
    expect(storeUiLanguage()).toBe('de')
    expect(i18n.language).toBe('en')
    expect(appliedUiLanguage()).toBe('en')
  })
})
