import { APP_SETTINGS_DEFAULTS } from '@/lib/db'
import type { UiLanguage } from '@/lib/i18n'
import { type BootHydrateResult, rehydrateAppSettings } from '@/lib/stores'

import { appSettingsUpdateOp } from './persist'
import type { DbCtx } from '../types'

/** Writes the defaults whole with `uiLanguage` the OS-resolved language, as a fresh install has. */
export async function resetAppSettings(
  ctx: DbCtx,
  uiLanguage: UiLanguage,
): Promise<BootHydrateResult> {
  await ctx.runInTransaction([
    appSettingsUpdateOp(ctx.db, { ...APP_SETTINGS_DEFAULTS, uiLanguage }),
  ])
  return rehydrateAppSettings(ctx.db)
}
