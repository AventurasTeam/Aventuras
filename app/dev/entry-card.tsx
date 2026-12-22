import { Platform, View } from 'react-native'

import EntryCardDevDocument from '@/components/dev/entry-card-dev-document'
import { ThemePicker } from '@/components/foundations/sections/theme-picker'
import { useDensity } from '@/lib/density'
import { appSettingsStore } from '@/lib/stores'
import { useTheme } from '@/lib/themes'

// EntryCard renders in a web document only, so the samples live in a 'use dom' host; the
// ThemePicker stays native, setting the root provider's theme, whose id threads into the doc.
export default function EntryCardDevRoute() {
  const { theme } = useTheme()
  const { resolved: density } = useDensity()
  const accentOverride = appSettingsStore.useAppSettings((s) => s.appearance.accentOverride ?? null)
  const readerFontScale = appSettingsStore.useAppSettings((s) => s.appearance.readerFontScale)
  return (
    <View className="flex-1 bg-bg-base">
      <ThemePicker />
      <EntryCardDevDocument
        themeId={theme.id}
        accentOverride={accentOverride}
        density={density}
        readerFontScale={readerFontScale}
        hostIsWebView={Platform.OS !== 'web'}
        dom={{ scrollEnabled: false, style: { flex: 1 } }}
      />
    </View>
  )
}
