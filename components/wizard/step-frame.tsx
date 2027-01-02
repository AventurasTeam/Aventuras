import { View } from 'react-native'

import { FormRow } from '@/components/compounds/form-row'
import { Heading } from '@/components/ui/heading'
import { Select, type SelectOption } from '@/components/ui/select'
import { t } from '@/lib/i18n'
import { wizardStore } from '@/lib/stores'
import { needsLead } from '@/lib/world'

import { StepNotice } from './step-notice'

function modeOptions(): SelectOption[] {
  return [
    {
      value: 'adventure',
      label: t('wizard:frame.mode.adventure.label'),
      description: t('wizard:frame.mode.adventure.description'),
    },
    {
      value: 'creative',
      label: t('wizard:frame.mode.creative.label'),
      description: t('wizard:frame.mode.creative.description'),
    },
  ]
}

function narrationOptions(): SelectOption[] {
  return [
    {
      value: 'first',
      label: t('wizard:frame.narration.first.label'),
      description: t('wizard:frame.narration.first.description'),
    },
    {
      value: 'second',
      label: t('wizard:frame.narration.second.label'),
      description: t('wizard:frame.narration.second.description'),
    },
    {
      value: 'third',
      label: t('wizard:frame.narration.third.label'),
      description: t('wizard:frame.narration.third.description'),
    },
  ]
}

export function StepFrame() {
  const mode = wizardStore.useWizard((s) => s.state.definition.mode)
  const narration = wizardStore.useWizard((s) => s.state.definition.narration)

  const lead = needsLead(mode, narration)

  return (
    <View className="gap-6">
      <Heading level={1}>{t('wizard:frame.heading')}</Heading>

      <FormRow label={t('wizard:frame.mode.label')} hint={t('wizard:frame.mode.hint')}>
        <Select
          mode="segment"
          label={t('wizard:frame.mode.label')}
          options={modeOptions()}
          value={mode}
          onValueChange={(next) =>
            wizardStore.patchDefinition({ mode: next as 'adventure' | 'creative' })
          }
        />
      </FormRow>

      <FormRow label={t('wizard:frame.narration.label')}>
        <Select
          mode="segment"
          label={t('wizard:frame.narration.label')}
          options={narrationOptions()}
          value={narration}
          onValueChange={(next) =>
            wizardStore.patchDefinition({ narration: next as 'first' | 'second' | 'third' })
          }
        />
      </FormRow>

      {lead ? <StepNotice message={t('wizard:frame.leadNotice')} /> : null}
    </View>
  )
}
