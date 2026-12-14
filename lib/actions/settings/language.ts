import { isBundledUiLanguage } from '@/lib/i18n'

import { appSettingsUpdateOp, persistAppSettingsOps } from './persist'
import type { DbCtx } from '../types'

/**
 * Stores the app's UI language and applies nothing: a change made here shows at the next start
 * (R22). Throws before writing when no bundle has `code`; throws `AppSettingsStaleStoreError` when
 * the write lands but the re-read fails (C2).
 */
export async function setUiLanguage(code: string, ctx: DbCtx): Promise<void> {
  if (!isBundledUiLanguage(code)) throw new Error(`setUiLanguage: not a bundled language: ${code}`)
  await persistAppSettingsOps([appSettingsUpdateOp(ctx.db, { uiLanguage: code })], ctx)
}
