import { eq } from 'drizzle-orm'

import { APP_SETTINGS_SINGLETON_ID, appSettings } from '@/lib/db'

import type { DbCtx } from '../types'

// Told apart by the row, never the error text; a failed or empty read can't say, so it refuses nothing.
export async function providerStillStored(db: DbCtx['db'], providerId: string): Promise<boolean> {
  try {
    const [row] = await db
      .select({ providers: appSettings.providers })
      .from(appSettings)
      .where(eq(appSettings.id, APP_SETTINGS_SINGLETON_ID))
    return row?.providers.some((p) => p.id === providerId) ?? true
  } catch {
    return true
  }
}
