import { getLocales } from 'expo-localization'
import { type ReactElement } from 'react'
import { ScrollView } from 'react-native'

import { Text } from '@/components/ui/text'

export default function UiLanguageDevScreen(): ReactElement {
  const tags = getLocales().map((locale) => locale.languageTag)
  return (
    <ScrollView
      keyboardShouldPersistTaps="handled"
      className="flex-1 bg-bg-base"
      contentContainerClassName="gap-2 p-4"
    >
      <Text size="lg">OS language tags</Text>
      <Text testID="os-language-tags">{tags.join(', ')}</Text>
    </ScrollView>
  )
}
