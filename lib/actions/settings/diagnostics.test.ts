import { eq, sql } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest'

import { APP_SETTINGS_DEFAULTS, APP_SETTINGS_SINGLETON_ID, appSettings } from '@/lib/db'
import { createTestDb } from '@/lib/db/__tests__/test-db'
import {
  __resetDiagnosticsGate,
  clearBuffers,
  configureDiagnosticsGate,
  getDiagnosticsSnapshot,
  logger,
} from '@/lib/diagnostics'
import type { UiLanguage } from '@/lib/i18n'
import {
  appSettingsStore,
  diagnosticsHubStore,
  HUB_INITIAL_STATE,
  rehydrateAppSettings,
  resetAllStores,
} from '@/lib/stores'

import { breakTheReRead } from './__tests__/settings-fixtures'
import { setDebugLevelEnabled, setDiagnosticsEnabled } from './diagnostics'
import { AppSettingsNotSavedError, AppSettingsStaleStoreError } from './errors'
import { resetAppSettings } from './reset'

let db: Awaited<ReturnType<typeof createTestDb>>['db']
let sqlite: Awaited<ReturnType<typeof createTestDb>>['sqlite']
let runInTransaction: Awaited<ReturnType<typeof createTestDb>>['runInTransaction']

beforeEach(async () => {
  ;({ db, sqlite, runInTransaction } = await createTestDb())
  await db.insert(appSettings).values({ id: APP_SETTINGS_SINGLETON_ID, ...APP_SETTINGS_DEFAULTS })
  await rehydrateAppSettings(db)
  __resetDiagnosticsGate()
  clearBuffers()
})
afterEach(() => {
  resetAllStores()
  clearBuffers()
  __resetDiagnosticsGate()
})

const readDiagnostics = async () => {
  const rows = await db
    .select()
    .from(appSettings)
    .where(eq(appSettings.id, APP_SETTINGS_SINGLETON_ID))
  return rows[0]?.diagnostics
}

function populateHub(): void {
  diagnosticsHubStore.openTab('calls')
  diagnosticsHubStore.setSlot('calls', (slot) => ({
    ...slot,
    search: 'openrouter',
    actionId: 'act_1',
  }))
  diagnosticsHubStore.bumpFocusTick()
}

describe('diagnostics toggle actions', () => {
  it('setDiagnosticsEnabled persists, re-hydrates, and the store reflects it', async () => {
    await setDiagnosticsEnabled(true, { db, runInTransaction })
    expect(await readDiagnostics()).toEqual({ enabled: true, debug_level_enabled: false })
    expect(appSettingsStore.getAppSettings().diagnostics.enabled).toBe(true)
  })

  it.each([
    ['setDiagnosticsEnabled', setDiagnosticsEnabled],
    ['setDebugLevelEnabled', setDebugLevelEnabled],
  ])('%s stamps updated_at', async (_name, write) => {
    vi.spyOn(Date, 'now').mockReturnValue(1_800_000_000_000)
    onTestFinished(() => {
      vi.restoreAllMocks()
    })

    await write(true, { db, runInTransaction })

    const [row] = await db
      .select({ updatedAt: appSettings.updatedAt })
      .from(appSettings)
      .where(eq(appSettings.id, APP_SETTINGS_SINGLETON_ID))
    expect(row?.updatedAt).toBe(1_800_000_000_000)
  })

  it('setDebugLevelEnabled preserves enabled', async () => {
    await setDiagnosticsEnabled(true, { db, runInTransaction })
    await setDebugLevelEnabled(true, { db, runInTransaction })
    expect(await readDiagnostics()).toEqual({ enabled: true, debug_level_enabled: true })
  })

  it('master on-write does NOT clear the in-memory buffers', async () => {
    configureDiagnosticsGate({ isEnabled: () => true, isDebugEnabled: () => true })
    logger.warn('pipeline.run_aborted')
    expect(getDiagnosticsSnapshot().logEntries.length).toBeGreaterThan(0)
    await setDiagnosticsEnabled(true, { db, runInTransaction })
    expect(getDiagnosticsSnapshot().logEntries.length).toBeGreaterThan(0)
  })

  it('master off-write clears the in-memory buffers', async () => {
    configureDiagnosticsGate({ isEnabled: () => true, isDebugEnabled: () => true })
    logger.warn('pipeline.run_aborted')
    expect(getDiagnosticsSnapshot().logEntries.length).toBeGreaterThan(0)
    await setDiagnosticsEnabled(false, { db, runInTransaction })
    expect(getDiagnosticsSnapshot().logEntries).toEqual([])
  })

  // C2: the write landed, so its caller must hear "saved, store stale", never success.
  it('throws the stale-store error after a landed write whose re-read fails', async () => {
    breakTheReRead(sqlite)

    await expect(setDiagnosticsEnabled(true, { db, runInTransaction })).rejects.toBeInstanceOf(
      AppSettingsStaleStoreError,
    )
    await expect(setDebugLevelEnabled(true, { db, runInTransaction })).rejects.toBeInstanceOf(
      AppSettingsStaleStoreError,
    )
    expect(await readDiagnostics()).toEqual({ enabled: true, debug_level_enabled: true })
  })

  it('clears the buffers for a landed off-write whose re-read fails', async () => {
    configureDiagnosticsGate({ isEnabled: () => true, isDebugEnabled: () => true })
    logger.warn('pipeline.run_aborted')
    breakTheReRead(sqlite)

    await expect(setDiagnosticsEnabled(false, { db, runInTransaction })).rejects.toBeInstanceOf(
      AppSettingsStaleStoreError,
    )
    expect(getDiagnosticsSnapshot().logEntries).toEqual([])
  })

  it('stops capture for a landed off-write whose re-read fails', async () => {
    const live = () => appSettingsStore.getAppSettings().diagnostics
    configureDiagnosticsGate({
      isEnabled: () => live().enabled,
      isDebugEnabled: () => live().debug_level_enabled,
    })
    await setDiagnosticsEnabled(true, { db, runInTransaction })
    await setDebugLevelEnabled(true, { db, runInTransaction })
    logger.warn('pipeline.run_aborted')
    expect(getDiagnosticsSnapshot().logEntries).toHaveLength(1)
    breakTheReRead(sqlite)

    await expect(setDiagnosticsEnabled(false, { db, runInTransaction })).rejects.toBeInstanceOf(
      AppSettingsStaleStoreError,
    )

    expect(live()).toEqual({ enabled: false, debug_level_enabled: true })
    logger.warn('pipeline.run_aborted')
    expect(getDiagnosticsSnapshot().logEntries).toEqual([])
  })

  it('saves nothing and keeps the buffers when there is no row to write', async () => {
    configureDiagnosticsGate({ isEnabled: () => true, isDebugEnabled: () => true })
    logger.warn('pipeline.run_aborted')
    await db.run(sql`DELETE FROM app_settings`)

    await expect(setDiagnosticsEnabled(false, { db, runInTransaction })).rejects.toBeInstanceOf(
      AppSettingsNotSavedError,
    )
    expect(getDiagnosticsSnapshot().logEntries.map((entry) => entry.kind)).toContain(
      'pipeline.run_aborted',
    )
  })

  it('toggling twice is reflected live in the store (not a captured snapshot)', async () => {
    await setDiagnosticsEnabled(true, { db, runInTransaction })
    expect(appSettingsStore.getAppSettings().diagnostics.enabled).toBe(true)
    await setDiagnosticsEnabled(false, { db, runInTransaction })
    expect(appSettingsStore.getAppSettings().diagnostics.enabled).toBe(false)
  })

  it('resetAppSettings writes defaults and re-hydrates ok', async () => {
    await db
      .update(appSettings)
      .set({ defaultProviderId: 'p9' })
      .where(eq(appSettings.id, APP_SETTINGS_SINGLETON_ID))
    const r = await resetAppSettings({ db, runInTransaction }, 'en' as UiLanguage)
    expect(r).toEqual({ status: 'ok' })
    expect(appSettingsStore.getAppSettings().defaultProviderId).toBeNull()
  })
})

describe('the hub store on a diagnostics write', () => {
  it('returns to its initial state, beside the buffers, after an off-write', async () => {
    configureDiagnosticsGate({ isEnabled: () => true, isDebugEnabled: () => true })
    logger.warn('pipeline.run_aborted')
    populateHub()

    await setDiagnosticsEnabled(false, { db, runInTransaction })

    expect(diagnosticsHubStore.getHub()).toStrictEqual(HUB_INITIAL_STATE)
    expect(getDiagnosticsSnapshot().logEntries).toEqual([])
  })

  it('returns to its initial state after a landed off-write whose re-read fails', async () => {
    configureDiagnosticsGate({ isEnabled: () => true, isDebugEnabled: () => true })
    logger.warn('pipeline.run_aborted')
    populateHub()
    breakTheReRead(sqlite)

    await expect(setDiagnosticsEnabled(false, { db, runInTransaction })).rejects.toBeInstanceOf(
      AppSettingsStaleStoreError,
    )

    expect(diagnosticsHubStore.getHub()).toStrictEqual(HUB_INITIAL_STATE)
    expect(getDiagnosticsSnapshot().logEntries).toEqual([])
  })

  it('is left as it was by an on-write', async () => {
    populateHub()
    const before = diagnosticsHubStore.getHub()

    await setDiagnosticsEnabled(true, { db, runInTransaction })

    expect(diagnosticsHubStore.getHub()).toBe(before)
  })

  it('is left as it was, and capture off, by a landed on-write whose re-read fails', async () => {
    populateHub()
    const before = diagnosticsHubStore.getHub()
    breakTheReRead(sqlite)

    await expect(setDiagnosticsEnabled(true, { db, runInTransaction })).rejects.toBeInstanceOf(
      AppSettingsStaleStoreError,
    )

    expect(diagnosticsHubStore.getHub()).toBe(before)
    expect(appSettingsStore.getAppSettings().diagnostics.enabled).toBe(false)
  })

  it('is left as it was by an off-write that saved nothing', async () => {
    populateHub()
    const before = diagnosticsHubStore.getHub()
    await db.run(sql`DELETE FROM app_settings`)

    await expect(setDiagnosticsEnabled(false, { db, runInTransaction })).rejects.toBeInstanceOf(
      AppSettingsNotSavedError,
    )

    expect(diagnosticsHubStore.getHub()).toBe(before)
  })
})
