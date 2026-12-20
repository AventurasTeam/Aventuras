import { expect } from 'vitest'

import { APP_SETTINGS_DEFAULTS } from '@/lib/db'

import { hydrateAppSettings } from '../app-settings/app-settings'

/** Hydrates the app settings store with defaults and `uiLanguage` as the stored code. */
export async function storeUiLanguage(uiLanguage: string): Promise<void> {
  expect(await hydrateAppSettings(async () => ({ ...APP_SETTINGS_DEFAULTS, uiLanguage }))).toEqual({
    status: 'ok',
  })
}
