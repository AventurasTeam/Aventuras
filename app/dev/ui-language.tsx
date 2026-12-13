import { getLocales } from 'expo-localization'
import { useState, type ReactElement } from 'react'
import { ScrollView, View } from 'react-native'

import { LanguagePicker } from '@/components/compounds/language-picker'
import { Button } from '@/components/ui/button'
import { Heading } from '@/components/ui/heading'
import { Sheet, SheetContent, SheetTrigger } from '@/components/ui/sheet'
import { Text } from '@/components/ui/text'
import { appliedUiLanguage, rebuildInUiLanguage, t } from '@/lib/i18n'
import { appSettingsStore } from '@/lib/stores'

export default function UiLanguageDevScreen(): ReactElement {
  const storedLanguage = appSettingsStore.useAppSettings((s) => s.uiLanguage)
  const [sheetOpen, setSheetOpen] = useState(false)
  const osTags = getLocales().map((locale) => locale.languageTag)
  return (
    <ScrollView
      keyboardShouldPersistTaps="handled"
      className="flex-1 bg-bg-base"
      contentContainerClassName="gap-4 p-4"
    >
      <View className="gap-1">
        <Heading level={3}>OS language tags</Heading>
        <Text>{osTags.join(', ')}</Text>
        <Text>{`stored ui_language: ${storedLanguage}`}</Text>
        <Text>{`applied: ${appliedUiLanguage()}`}</Text>
      </View>
      <View className="gap-1">
        <Heading level={3}>Rebuild</Heading>
        <Text variant="muted" size="xs">
          A pick rebuilds the tree in that language and writes nothing.
        </Text>
        <LanguagePicker value={appliedUiLanguage()} onChange={rebuildInUiLanguage} />
      </View>
      <View className="gap-1">
        <Heading level={3}>App strings</Heading>
        <Text>{t('chrome.appSettings')}</Text>
        <Text>{t('chrome.back')}</Text>
        <Text>{t('unsavedChanges.body')}</Text>
      </View>
      <Sheet ariaLabel="UI language sheet probe" open={sheetOpen} onOpenChange={setSheetOpen}>
        <SheetTrigger asChild>
          <Button variant="secondary">
            <Text>Open sheet</Text>
          </Button>
        </SheetTrigger>
        <SheetContent anchor="bottom" size="short">
          <View className="flex-col gap-3">
            <Heading level={4}>{t('unsavedChanges.title')}</Heading>
            <Text>{t('unsavedChanges.body')}</Text>
            <Button onPress={() => setSheetOpen(false)}>
              <Text>{t('close')}</Text>
            </Button>
          </View>
        </SheetContent>
      </Sheet>
    </ScrollView>
  )
}
