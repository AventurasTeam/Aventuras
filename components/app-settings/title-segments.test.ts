import { describe, expect, it, vi } from 'vitest'

import { t } from '@/lib/i18n'

import type { AppSettingsRailTabId } from './tabs'
import { appSettingsTitleSegments } from './title-segments'

const labels = (segments: { label: string }[]) => segments.map((segment) => segment.label)

describe('appSettingsTitleSegments', () => {
  it('reads App Settings alone, with no link, off phone or on the phone tab list', () => {
    const requestTab = vi.fn<(id: AppSettingsRailTabId | null) => void>()
    for (const segments of [
      appSettingsTitleSegments(false, 'profiles', requestTab),
      appSettingsTitleSegments(false, null, requestTab),
      appSettingsTitleSegments(true, null, requestTab),
    ]) {
      expect(labels(segments)).toEqual([t('settings:title')])
      expect(segments[0]?.onPress).toBeUndefined()
    }
  })

  it('names the open tab on phone, and its parent segment asks for the tab list', () => {
    const requestTab = vi.fn<(id: AppSettingsRailTabId | null) => void>()
    const segments = appSettingsTitleSegments(true, 'embedding-models', requestTab)
    expect(labels(segments)).toEqual([t('settings:title'), t('settings:tabs.embeddingModels')])

    segments[0]?.onPress?.()

    expect(requestTab).toHaveBeenCalledExactlyOnceWith(null)
  })
})
