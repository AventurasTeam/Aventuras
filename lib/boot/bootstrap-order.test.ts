import { eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { normalizeAppSettingsRow } from '@/lib/actions/settings/normalize'
import { APP_SETTINGS_DEFAULTS, APP_SETTINGS_SINGLETON_ID, appSettings } from '@/lib/db'
import { createTestDb } from '@/lib/db/__tests__/test-db'
import { __resetDiagnosticsGate, clearBuffers, getDiagnosticsSnapshot } from '@/lib/diagnostics'
import { recoverInFlightRuns } from '@/lib/pipeline'
import { rehydrateAppSettings, resetAllStores } from '@/lib/stores'

import { __resetCrashRecoveryGuard, runBootstrap } from './bootstrap'

// Auto-spy (call-through), so the ordering assertions observe the real invocation sequence rather
// than just the source order. invocationCallOrder is a global monotonic counter. The normalize is
// spied at its own module, which the actions barrel bootstrap imports from re-exports.
vi.mock('@/lib/actions/settings/normalize', { spy: true })
vi.mock('@/lib/pipeline', { spy: true })
vi.mock('@/lib/stores', { spy: true })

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
  vi.clearAllMocks()
})

describe('runBootstrap phase ordering', () => {
  it('invokes-and-awaits crash recovery before settings hydration starts', async () => {
    const r = await runBootstrap(ctx)
    expect(r).toEqual({ status: 'ok' })

    const recoverOrder = vi.mocked(recoverInFlightRuns).mock.invocationCallOrder[0]
    const hydrateOrder = vi.mocked(rehydrateAppSettings).mock.invocationCallOrder[0]
    expect(recoverOrder).toBeGreaterThan(0)
    expect(hydrateOrder).toBeGreaterThan(recoverOrder)
  })

  it('normalizes the row after crash recovery and before the first settings load', async () => {
    expect(await runBootstrap(ctx)).toEqual({ status: 'ok' })

    const recoverOrder = vi.mocked(recoverInFlightRuns).mock.invocationCallOrder[0]
    const normalizeOrder = vi.mocked(normalizeAppSettingsRow).mock.invocationCallOrder[0]
    const hydrateOrder = vi.mocked(rehydrateAppSettings).mock.invocationCallOrder[0]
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

    expect(await runBootstrap(ctx)).toEqual({ status: 'ok' })

    expect(rehydrateAppSettings).toHaveBeenCalledOnce()
    expect(
      getDiagnosticsSnapshot()
        .logEntries.filter((entry) => entry.kind === 'bootstrap.app_settings_normalize_failed')
        .map((entry) => entry.fields),
    ).toEqual([{ error: 'disk I/O error' }])
  })
})
