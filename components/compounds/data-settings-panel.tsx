import { type ReactElement } from 'react'
import { View } from 'react-native'

import { Button } from '@/components/ui/button'
import { Text } from '@/components/ui/text'
import { t } from '@/lib/i18n'

const DATA_ACTIONS = ['backup', 'restore', 'exportAll'] as const

export function DataSettingsPanel(): ReactElement {
  return (
    <View className="gap-4">
      {DATA_ACTIONS.map((action) => (
        <View key={action} className="items-start gap-1.5">
          <Button variant="secondary" disabled>
            <Text>{t(`settings:data.${action}.label`)}</Text>
          </Button>
          <Text variant="muted" size="sm">
            {t(`settings:data.${action}.description`)}
          </Text>
        </View>
      ))}
    </View>
  )
}
