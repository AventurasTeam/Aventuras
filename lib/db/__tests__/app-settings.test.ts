import { describe, expect, it } from 'vitest'

import type { UiLanguage } from '@/lib/i18n'

import { ensureAppSettingsSingleton } from '../app-settings/app-settings-defaults'
import { appSettings } from '../schema'
import { createTestDb } from './test-db'

describe('ensureAppSettingsSingleton', () => {
  it('creates the singleton with diagnostics flags false', async () => {
    const { db } = await createTestDb()
    await ensureAppSettingsSingleton(db, 'en' as UiLanguage)
    const rows = await db.select().from(appSettings)
    expect(rows).toHaveLength(1)
    expect(rows[0].id).toBe('singleton')
    expect(rows[0].diagnostics).toEqual({ enabled: false, debug_level_enabled: false })
  })

  it('writes the UI language it is given', async () => {
    const { db } = await createTestDb()
    await ensureAppSettingsSingleton(db, 'de' as UiLanguage)
    const [row] = await db.select({ uiLanguage: appSettings.uiLanguage }).from(appSettings)
    expect(row.uiLanguage).toBe('de')
  })

  it('is idempotent: a second call neither duplicates the row nor rewrites its language', async () => {
    const { db } = await createTestDb()
    await ensureAppSettingsSingleton(db, 'de' as UiLanguage)
    await ensureAppSettingsSingleton(db, 'fr' as UiLanguage)
    const rows = await db.select().from(appSettings)
    expect(rows).toHaveLength(1)
    expect(rows[0].uiLanguage).toBe('de')
  })
})
