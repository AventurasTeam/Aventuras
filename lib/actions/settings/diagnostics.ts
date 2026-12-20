import { type AppSettingsDiagnostics, appSettings } from '@/lib/db'
import { clearBuffers } from '@/lib/diagnostics'
import { rehydrateAppSettings } from '@/lib/stores'

import { jsonMergeObject } from './json-write'
import { appSettingsUpdateOp } from './persist'
import type { DbCtx } from '../types'

async function persist(ctx: DbCtx, patch: Partial<AppSettingsDiagnostics>): Promise<void> {
  await ctx.runInTransaction([
    appSettingsUpdateOp(ctx.db, {
      diagnostics: jsonMergeObject(appSettings.diagnostics, patch),
    }),
  ])
  await rehydrateAppSettings(ctx.db)
}

export async function setDiagnosticsEnabled(value: boolean, ctx: DbCtx): Promise<void> {
  await persist(ctx, { enabled: value })
  if (!value) clearBuffers()
}

export async function setDebugLevelEnabled(value: boolean, ctx: DbCtx): Promise<void> {
  await persist(ctx, { debug_level_enabled: value })
}
