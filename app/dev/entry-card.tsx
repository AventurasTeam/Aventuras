import { View } from 'react-native'

import EntryCardDevDocument from '@/components/dev/entry-card-dev-document'
import { ThemePicker } from '@/components/foundations/sections/theme-picker'
import { useTheme } from '@/lib/themes'

// EntryCard renders in a web document only, so the samples live in a 'use dom' host; the
// ThemePicker stays native, setting the root provider's theme, whose id threads into the doc.
export default function EntryCardDevRoute() {
  const { theme } = useTheme()
  return (
    <View className="flex-1 bg-bg-base">
      <ThemePicker />
      <EntryCardDevDocument themeId={theme.id} dom={{ scrollEnabled: false, style: { flex: 1 } }} />
    </View>
  )
}
