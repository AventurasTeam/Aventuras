import { eq } from 'drizzle-orm'

import { APP_SETTINGS_DEFAULTS, APP_SETTINGS_SINGLETON_ID, appSettings } from '@/lib/db'
import type { UiLanguage } from '@/lib/i18n'
import { type BootHydrateResult, rehydrateAppSettings } from '@/lib/stores'

import type { DbCtx } from '../types'

/** Writes the defaults whole with `uiLanguage` the OS-resolved language, as a fresh install has. */
export async function resetAppSettings(
  ctx: DbCtx,
  uiLanguage: UiLanguage,
): Promise<BootHydrateResult> {
  await ctx.db
    .update(appSettings)
    .set({ ...APP_SETTINGS_DEFAULTS, uiLanguage })
    .where(eq(appSettings.id, APP_SETTINGS_SINGLETON_ID))
  return rehydrateAppSettings(ctx.db)
}
