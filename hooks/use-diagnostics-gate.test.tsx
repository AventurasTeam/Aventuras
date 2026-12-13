// @vitest-environment jsdom
import { act, cleanup, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { setDiagnosticsEnabled } from '@/lib/actions'
import { ensureDiagnosticsGate } from '@/lib/boot/bootstrap'
import { APP_SETTINGS_DEFAULTS, APP_SETTINGS_SINGLETON_ID, appSettings, type DbCtx } from '@/lib/db'
import { createTestDb } from '@/lib/db/__tests__/test-db'
import { __resetDiagnosticsGate, clearBuffers, isDiagnosticsEnabled } from '@/lib/diagnostics'
import { rehydrateAppSettings, resetAllStores } from '@/lib/stores'

import { useDiagnosticsGate } from './use-diagnostics-gate'

let ctx: DbCtx

async function seedStored(enabled: boolean) {
  const testDb = await createTestDb()
  ctx = { db: testDb.db, runInTransaction: testDb.runInTransaction }
  await testDb.db.insert(appSettings).values({
    id: APP_SETTINGS_SINGLETON_ID,
    ...APP_SETTINGS_DEFAULTS,
    diagnostics: { enabled, debug_level_enabled: false },
  })
  expect(await rehydrateAppSettings(testDb.db)).toEqual({ status: 'ok' })
}

beforeEach(() => {
  __resetDiagnosticsGate()
  ensureDiagnosticsGate()
})

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  resetAllStores()
  clearBuffers()
  __resetDiagnosticsGate()
})

describe('useDiagnosticsGate', () => {
  it('reads all three off with the stored flag off outside a dev build', async () => {
    await seedStored(false)
    const { result } = renderHook(() => useDiagnosticsGate())
    expect(result.current).toEqual({
      effectiveEnabled: false,
      storedEnabled: false,
      forcedOn: false,
    })
    expect(result.current.effectiveEnabled).toBe(isDiagnosticsEnabled())
  })

  it('turns the effective gate on with the stored flag', async () => {
    await seedStored(true)
    const { result } = renderHook(() => useDiagnosticsGate())
    expect(result.current).toEqual({
      effectiveEnabled: true,
      storedEnabled: true,
      forcedOn: false,
    })
    expect(result.current.effectiveEnabled).toBe(isDiagnosticsEnabled())
  })

  it('forces the effective gate on in a dev build, the stored flag left off', async () => {
    vi.stubGlobal('__DEV__', true)
    await seedStored(false)
    const { result } = renderHook(() => useDiagnosticsGate())
    expect(result.current).toEqual({
      effectiveEnabled: true,
      storedEnabled: false,
      forcedOn: true,
    })
    expect(result.current.effectiveEnabled).toBe(isDiagnosticsEnabled())
  })

  it('re-renders with the stored value each write leaves', async () => {
    await seedStored(false)
    const { result } = renderHook(() => useDiagnosticsGate())
    expect(result.current.storedEnabled).toBe(false)

    await act(async () => {
      await setDiagnosticsEnabled(true, ctx)
    })
    expect(result.current).toEqual({
      effectiveEnabled: true,
      storedEnabled: true,
      forcedOn: false,
    })
    expect(result.current.effectiveEnabled).toBe(isDiagnosticsEnabled())

    await act(async () => {
      await setDiagnosticsEnabled(false, ctx)
    })
    expect(result.current.storedEnabled).toBe(false)
    expect(result.current.effectiveEnabled).toBe(false)
    expect(result.current.effectiveEnabled).toBe(isDiagnosticsEnabled())
  })
})
