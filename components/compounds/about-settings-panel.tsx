import { type ReactElement } from 'react'
import { Platform, Pressable, View } from 'react-native'

import { FormRow } from '@/components/compounds/form-row'
import { Text } from '@/components/ui/text'
import { useTier } from '@/hooks/use-tier'
import { t } from '@/lib/i18n'
import { webEnterProps } from '@/lib/keyboard'
import { cn } from '@/lib/utils'

export const REPOSITORY_URL = 'https://github.com/AventurasTeam/Aventuras'
export const LICENCE_URL = 'https://github.com/AventurasTeam/Aventuras/blob/main/LICENSE.md'

export type AboutSettingsPanelProps = {
  version: string
  osName: string
  /** null where the platform gives none (the browser web export). */
  osVersion: string | null
  onOpenUrl: (url: string) => void
}

type ExternalLinkProps = {
  label: string
  url: string
  onOpenUrl: (url: string) => void
}

function ExternalLink({ label, url, onOpenUrl }: ExternalLinkProps): ReactElement {
  const isPhone = useTier() === 'phone'
  const open = () => onOpenUrl(url)
  return (
    <Pressable
      accessibilityRole="link"
      onPress={open}
      {...webEnterProps(open)}
      className={cn(
        'self-start py-2 active:opacity-70',
        isPhone && 'min-h-touch justify-center',
        Platform.select({
          web: 'cursor-pointer outline-none focus-visible:rounded-sm focus-visible:ring-2 focus-visible:ring-focus-ring',
        }),
      )}
    >
      <Text size="sm" className="text-accent underline">
        {label}
      </Text>
    </Pressable>
  )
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
        <ExternalLink
          label={t('settings:about.licenceName')}
          url={LICENCE_URL}
          onOpenUrl={onOpenUrl}
        />
      </FormRow>
      <FormRow label={t('settings:about.repository')}>
        <ExternalLink label={REPOSITORY_URL} url={REPOSITORY_URL} onOpenUrl={onOpenUrl} />
      </FormRow>
    </View>
  )
}
