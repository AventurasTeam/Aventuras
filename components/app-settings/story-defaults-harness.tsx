import type { ReactElement, ReactNode } from 'react'
import { View } from 'react-native'

import { TierMark } from '@/hooks/tier-probe'
import type { AppSettingsOp } from '@/lib/actions'
import type { StorySettings } from '@/lib/db'
import { appSettingsStore, hydrateAppSettings, type AppSettingsSnapshot } from '@/lib/stores'

import { AppSettingsSaveSessionProvider } from './save-session'
import { AppSettingsSaveBar } from './save-session-chrome'

/** Changes the store as a landed write does. */
export async function putAppSettings(
  change: (current: AppSettingsSnapshot) => AppSettingsSnapshot,
): Promise<void> {
  const result = await hydrateAppSettings(async () => change(appSettingsStore.getAppSettings()))
  if (result.status !== 'ok') throw new Error(`The fake write didn't land: ${result.error}`)
}

function landed(current: AppSettingsSnapshot, op: AppSettingsOp): AppSettingsSnapshot {
  switch (op.kind) {
    case 'patch-default-story-settings': {
      const defaultStorySettings: Partial<StorySettings> = {
        ...current.defaultStorySettings,
        ...op.patch.set,
      }
      for (const key of op.patch.remove ?? []) delete defaultStorySettings[key]
      return { ...current, defaultStorySettings }
    }
    case 'set-default-suggestion-categories':
      return {
        ...current,
        defaultSuggestionCategories: {
          ...current.defaultSuggestionCategories,
          [op.mode]: op.categories,
        },
      }
    case 'set-lore-create-cap':
      return { ...current, closeLoreCreateCap: op.value }
    default:
      throw new Error(`Story Defaults writes no ${op.kind}`)
  }
}

/** A session's commit over the store alone: it lands before it resolves. */
export const commitToStore = (ops: readonly AppSettingsOp[]): Promise<void> =>
  putAppSettings((current) => ops.reduce(landed, current))

/** Stories only. `onCommit` sees each call's ops before they land in the store. */
export function StoryDefaultsHarness({
  onCommit,
  children,
}: {
  onCommit?: (ops: readonly AppSettingsOp[]) => void
  children: ReactNode
}): ReactElement {
  const commit = async (ops: AppSettingsOp[]) => {
    onCommit?.(ops)
    await commitToStore(ops)
  }
  return (
    <AppSettingsSaveSessionProvider onCommit={commit}>
      <View className="bg-bg-base">
        <TierMark />
        <View className="p-4">{children}</View>
        <AppSettingsSaveBar enabled />
      </View>
    </AppSettingsSaveSessionProvider>
  )
}
