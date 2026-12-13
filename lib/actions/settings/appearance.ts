import { appSettings, type Appearance, type ReaderFontScale } from '@/lib/db'
import type { DensitySetting } from '@/lib/density'
import { normalizeHexColor } from '@/lib/hex-color'

import { jsonMergeObject } from './json-write'
import { appSettingsUpdateOp, persistAppSettingsOps } from './persist'
import type { DbCtx } from '../types'

// A null patch value makes json_patch delete the key, which is how the optional accent clears.
type AppearancePatch = Partial<Omit<Appearance, 'accentOverride'>> & {
  accentOverride?: string | null
}

/**
 * Rejects when the write fails, with the store unchanged; throws `AppSettingsStaleStoreError` when
 * the write lands but the re-read fails (C2).
 */
async function mergeAppearance(patch: AppearancePatch, ctx: DbCtx): Promise<void> {
  await persistAppSettingsOps(
    [appSettingsUpdateOp(ctx.db, { appearance: jsonMergeObject(appSettings.appearance, patch) })],
    ctx,
  )
}

export async function setAppearanceThemeId(themeId: string, ctx: DbCtx): Promise<void> {
  await mergeAppearance({ themeId }, ctx)
}

export async function setAppearanceDensity(density: DensitySetting, ctx: DbCtx): Promise<void> {
  await mergeAppearance({ density }, ctx)
}

export async function setReaderFontScale(scale: ReaderFontScale, ctx: DbCtx): Promise<void> {
  await mergeAppearance({ readerFontScale: scale }, ctx)
}

export async function setShowJumpToBottom(show: boolean, ctx: DbCtx): Promise<void> {
  await mergeAppearance({ showJumpToBottom: show }, ctx)
}

/** null clears the key; a non-hex string throws before writing. */
export async function setAccentOverride(hex: string | null, ctx: DbCtx): Promise<void> {
  if (hex === null) {
    await mergeAppearance({ accentOverride: null }, ctx)
    return
  }
  const normalized = normalizeHexColor(hex)
  if (normalized === null) throw new Error(`setAccentOverride: not a hex color: ${hex}`)
  await mergeAppearance({ accentOverride: normalized }, ctx)
}

export async function setReaderRailCollapsed(collapsed: boolean, ctx: DbCtx): Promise<void> {
  await mergeAppearance({ readerRailCollapsed: collapsed }, ctx)
}
