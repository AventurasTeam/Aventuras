import { type AppSettingsDiagnostics, appSettings } from '@/lib/db'
import { clearBuffers } from '@/lib/diagnostics'
import { appSettingsStore, diagnosticsHubStore } from '@/lib/stores'

import { AppSettingsStaleStoreError } from './errors'
import { jsonMergeObject } from './json-write'
import { appSettingsUpdateOp, persistAppSettingsOps } from './persist'
import type { DbCtx } from '../types'

function persist(ctx: DbCtx, patch: Partial<AppSettingsDiagnostics>): Promise<void> {
  return persistAppSettingsOps(
    [appSettingsUpdateOp(ctx.db, { diagnostics: jsonMergeObject(appSettings.diagnostics, patch) })],
    ctx,
  )
}

export async function setDiagnosticsEnabled(value: boolean, ctx: DbCtx): Promise<void> {
  try {
    await persist(ctx, { enabled: value })
  } catch (error) {
    // A stale off-write landed. The gate reads the store, so capture, the hub's links and the
    // probe's disk writes would go on until a later re-read.
    if (!value && error instanceof AppSettingsStaleStoreError) {
      appSettingsStore.applyDiagnostics({ enabled: false })
      clearBuffers()
      diagnosticsHubStore.reset()
    }
    throw error
  }
  if (!value) {
    clearBuffers()
    diagnosticsHubStore.reset()
  }
}

export async function setDebugLevelEnabled(value: boolean, ctx: DbCtx): Promise<void> {
  await persist(ctx, { debug_level_enabled: value })
}
