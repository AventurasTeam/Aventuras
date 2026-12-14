import { eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { normalizeAppSettingsRow } from '@/lib/actions/settings/normalize'
import {
  APP_SETTINGS_DEFAULTS,
  APP_SETTINGS_SINGLETON_ID,
  appSettings,
  ensureAppSettingsSingleton,
} from '@/lib/db'
import { createTestDb } from '@/lib/db/__tests__/test-db'
import { __resetDiagnosticsGate, clearBuffers, getDiagnosticsSnapshot } from '@/lib/diagnostics'
import { __resetUiLanguages, type UiLanguage } from '@/lib/i18n'
import { recoverInFlightRuns } from '@/lib/pipeline'
import { rehydrateAppSettings, resetAllStores } from '@/lib/stores'

import { __resetCrashRecoveryGuard, type BootOptions, runBootstrap } from './bootstrap'

// Auto-spy (call-through) so ordering assertions see the real invocation sequence. The normalize is
// spied at its own module: bootstrap reaches it through the actions barrel's re-export of it.
vi.mock('@/lib/actions/settings/normalize', { spy: true })
// The barrel, not the defaults module: vitest.setup.ts loads the barrel first, so a mock of the
// module never reaches its binding. Wrapped by hand: the constants stay the objects the store reads.
vi.mock('@/lib/db', async (importOriginal) => {
  const actual = await importOriginal<{
    ensureAppSettingsSingleton: typeof ensureAppSettingsSingleton
  }>()
  return { ...actual, ensureAppSettingsSingleton: vi.fn(actual.ensureAppSettingsSingleton) }
})
vi.mock('@/lib/pipeline', { spy: true })
vi.mock('@/lib/stores', { spy: true })

const BOOT: BootOptions = { osLanguage: 'en' as UiLanguage }

const firstCall = (mock: { mock: { invocationCallOrder: number[] } }) =>
  mock.mock.invocationCallOrder[0]

let ctx: Awaited<ReturnType<typeof createTestDb>>

beforeEach(async () => {
  ctx = await createTestDb()
  await ctx.db
    .insert(appSettings)
    .values({ id: APP_SETTINGS_SINGLETON_ID, ...APP_SETTINGS_DEFAULTS })
  __resetDiagnosticsGate()
  __resetCrashRecoveryGuard()
})
afterEach(() => {
  resetAllStores()
  __resetUiLanguages()
  vi.clearAllMocks()
})

describe('runBootstrap phase ordering', () => {
  it('invokes-and-awaits crash recovery before settings hydration starts', async () => {
    const r = await runBootstrap(ctx, BOOT)
    expect(r).toEqual({ status: 'ok' })

    const recoverOrder = firstCall(vi.mocked(recoverInFlightRuns))
    const hydrateOrder = firstCall(vi.mocked(rehydrateAppSettings))
    expect(recoverOrder).toBeGreaterThan(0)
    expect(hydrateOrder).toBeGreaterThan(recoverOrder)
  })

  it('inserts the singleton before crash recovery, the normalize and the first load', async () => {
    expect(await runBootstrap(ctx, BOOT)).toEqual({ status: 'ok' })

    expect(ensureAppSettingsSingleton).toHaveBeenCalledExactlyOnceWith(ctx.db, 'en')
    const insertOrder = firstCall(vi.mocked(ensureAppSettingsSingleton))
    expect(insertOrder).toBeGreaterThan(0)
    expect(firstCall(vi.mocked(recoverInFlightRuns))).toBeGreaterThan(insertOrder)
    expect(firstCall(vi.mocked(normalizeAppSettingsRow))).toBeGreaterThan(insertOrder)
    expect(firstCall(vi.mocked(rehydrateAppSettings))).toBeGreaterThan(insertOrder)
  })

  it('normalizes the row after crash recovery and before the first settings load', async () => {
    expect(await runBootstrap(ctx, BOOT)).toEqual({ status: 'ok' })

    const recoverOrder = firstCall(vi.mocked(recoverInFlightRuns))
    const normalizeOrder = firstCall(vi.mocked(normalizeAppSettingsRow))
    const hydrateOrder = firstCall(vi.mocked(rehydrateAppSettings))
    expect(normalizeOrder).toBeGreaterThan(recoverOrder)
    expect(hydrateOrder).toBeGreaterThan(normalizeOrder)
  })

  it('still loads the settings when the normalize throws, and logs it under the stored toggle', async () => {
    clearBuffers()
    // runBootstrap's gate reads the stored toggle, so the row turns diagnostics on.
    await ctx.db
      .update(appSettings)
      .set({ diagnostics: { enabled: true, debug_level_enabled: false } })
      .where(eq(appSettings.id, APP_SETTINGS_SINGLETON_ID))
    vi.mocked(normalizeAppSettingsRow).mockRejectedValueOnce(new Error('disk I/O error'))

    expect(await runBootstrap(ctx, BOOT)).toEqual({ status: 'ok' })

    expect(rehydrateAppSettings).toHaveBeenCalledOnce()
    expect(
      getDiagnosticsSnapshot()
        .logEntries.filter((entry) => entry.kind === 'bootstrap.app_settings_normalize_failed')
        .map((entry) => entry.fields),
    ).toEqual([{ error: 'disk I/O error' }])
  })
})
