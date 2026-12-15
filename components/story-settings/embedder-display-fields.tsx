import { View } from 'react-native'

import { FormRow } from '@/components/compounds/form-row'
import { Chip } from '@/components/ui/chip'
import { Text } from '@/components/ui/text'
import { t } from '@/lib/i18n'

import type { StoryEmbedderDisplay } from './embedder-display'

type EmbedderDisplayFieldsProps = {
  display: StoryEmbedderDisplay
}

export function EmbedderDisplayFields({ display }: EmbedderDisplayFieldsProps) {
  return (
    <>
      <FormRow label={t('storySettings:memory.field.model')}>
        <View className="flex-row flex-wrap items-center gap-2">
          <Chip>
            <Text size="xs" className="font-mono">
              {display.backend}
            </Text>
          </Chip>
          {display.identity.name != null ? (
            <Text
              size="sm"
              variant={display.identity.nameMuted ? 'muted' : 'default'}
              className={display.identity.nameMuted ? undefined : 'font-medium'}
            >
              {display.identity.name}
            </Text>
          ) : null}
        </View>
        {display.identity.rawId != null ? (
          <Text size="xs" variant="secondary" className="font-mono">
            {display.identity.rawId}
          </Text>
        ) : null}
      </FormRow>

      {display.executionProvider != null ? (
        <FormRow label={t('storySettings:memory.field.executionProvider')}>
          <Text size="sm">{display.executionProvider}</Text>
        </FormRow>
      ) : null}

      {display.effectiveDim != null ? (
        <FormRow
          label={t('storySettings:memory.field.effectiveDim')}
          hint={t('storySettings:memory.effectiveDimHint')}
        >
          <Text size="sm">{display.effectiveDim}</Text>
        </FormRow>
      ) : null}
    </>
  )
}
