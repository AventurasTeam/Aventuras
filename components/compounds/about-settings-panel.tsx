import { type ReactElement } from 'react'
import { View } from 'react-native'

import { FormRow } from '@/components/compounds/form-row'
import { TextLink } from '@/components/compounds/text-link'
import { Text } from '@/components/ui/text'
import { t } from '@/lib/i18n'

const REPOSITORY_URL = 'https://github.com/AventurasTeam/Aventuras'
const LICENCE_URL = 'https://github.com/AventurasTeam/Aventuras/blob/main/LICENSE.md'

export type AboutSettingsPanelProps = {
  version: string
  osName: string
  /** null where the platform gives none (the browser web export). */
  osVersion: string | null
  onOpenUrl: (url: string) => void
}

export function AboutSettingsPanel({
  version,
  osName,
  osVersion,
  onOpenUrl,
}: AboutSettingsPanelProps): ReactElement {
  return (
    <View className="gap-4">
      <FormRow label={t('settings:about.version')}>
        <Text size="sm" className="py-2">
          {version}
        </Text>
      </FormRow>
      <FormRow label={t('settings:about.os')}>
        <Text size="sm" className="py-2">
          {osVersion
            ? t('settings:about.osWithVersion', { name: osName, version: osVersion })
            : osName}
        </Text>
      </FormRow>
      <FormRow label={t('settings:about.licence')}>
        <TextLink
          label={t('settings:about.licenceName')}
          onPress={() => onOpenUrl(LICENCE_URL)}
          className="self-start py-2"
        />
      </FormRow>
      <FormRow label={t('settings:about.repository')}>
        <TextLink
          label={REPOSITORY_URL}
          onPress={() => onOpenUrl(REPOSITORY_URL)}
          className="self-start py-2"
        />
      </FormRow>
    </View>
  )
}
