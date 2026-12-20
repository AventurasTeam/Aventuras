import { type AppSettingsDiagnostics, appSettings } from '@/lib/db'
import { clearBuffers } from '@/lib/diagnostics'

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
    // A stale off-write landed: the buffers go, as off means, though the store still shows on.
    if (!value && error instanceof AppSettingsStaleStoreError) clearBuffers()
    throw error
  }
  if (!value) clearBuffers()
}

export async function setDebugLevelEnabled(value: boolean, ctx: DbCtx): Promise<void> {
  await persist(ctx, { debug_level_enabled: value })
}
