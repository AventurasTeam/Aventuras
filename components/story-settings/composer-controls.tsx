import { type ReactElement } from 'react'
import { View } from 'react-native'

import { FormRow } from '@/components/compounds/form-row'
import { SwitchRow } from '@/components/compounds/switch-row'
import { Select } from '@/components/ui/select'
import { Stepper } from '@/components/ui/stepper'
import { Text } from '@/components/ui/text'
import { SUGGESTION_COUNT_MAX, SUGGESTION_COUNT_MIN, type StoryMode } from '@/lib/db'
import { t } from '@/lib/i18n'

import type { ComposerPrefs } from './composer-prefs'

/** Why a story's mode can't be read: none recorded, or one this version doesn't know. */
export type ComposerModeProblem = 'missing' | 'unrecognized'

export type ComposerControlsProps = {
  value: ComposerPrefs
  /** Gets `value` with one preference changed. */
  onChange: (next: ComposerPrefs) => void
  /** The story's mode, or why it has none; `new-stories` for the defaults: nothing gates there. */
  mode: StoryMode | ComposerModeProblem | 'new-stories'
  /** The host's own gate, over all four controls. */
  disabled?: boolean
  disabledReason?: string
}

// principles.md → Composer mode: adventure-only. Creative hides the picker whatever the toggle
// holds, so outside adventure the toggle would be inert.
function modesGateHintOf(mode: ComposerControlsProps['mode']): string | undefined {
  switch (mode) {
    case 'new-stories':
    case 'adventure':
      return undefined
    case 'creative':
      return t('storySettings:generation.composerModesCreative')
    case 'missing':
    case 'unrecognized':
      return t(`storySettings:generation.composerModesUnavailable.${mode}`)
  }
}

/**
 * The four Composer preferences, for a story and for the defaults new stories copy. No wrapper of
 * its own: the host's gap spaces the rows.
 */
export function ComposerControls({
  value,
  onChange,
  mode,
  disabled = false,
  disabledReason,
}: ComposerControlsProps): ReactElement {
  const { composerModesEnabled, composerWrapPov, suggestionsEnabled, suggestionCount } = value
  const modesGateHint = modesGateHintOf(mode)
  // story-settings.md → Authoring aids: inert only with modes and suggestions both off, or outside
  // adventure. Disabled, not discarded: an edit made before stays in the session.
  const wrapPovInert = (!composerModesEnabled && !suggestionsEnabled) || modesGateHint != null
  const wrapPovHint = wrapPovInert
    ? t('storySettings:generation.composerWrapPovInert')
    : mode === 'new-stories'
      ? t('storySettings:generation.composerWrapPovNewStories')
      : t('storySettings:generation.composerWrapPovHint')

  return (
    <>
      <SwitchRow
        label={t('storySettings:generation.composerModes')}
        hint={modesGateHint ?? t('storySettings:generation.composerModesHint')}
        checked={composerModesEnabled}
        onCheckedChange={(next) => onChange({ ...value, composerModesEnabled: next })}
        disabled={disabled || modesGateHint != null}
        disabledReason={disabled ? disabledReason : modesGateHint}
      />

      <FormRow label={t('storySettings:generation.composerWrapPov')} hint={wrapPovHint}>
        <Select
          mode="segment"
          label={t('storySettings:generation.composerWrapPov')}
          options={[
            { value: 'first', label: t('storySettings:generation.wrapPov.first') },
            { value: 'third', label: t('storySettings:generation.wrapPov.third') },
          ]}
          value={composerWrapPov}
          onValueChange={(next) =>
            onChange({ ...value, composerWrapPov: next === 'first' ? 'first' : 'third' })
          }
          disabled={disabled || wrapPovInert}
          disabledReason={disabled ? disabledReason : undefined}
        />
      </FormRow>

      <SwitchRow
        label={t('storySettings:generation.suggestions')}
        hint={t('storySettings:generation.suggestionsHint')}
        checked={suggestionsEnabled}
        onCheckedChange={(next) => onChange({ ...value, suggestionsEnabled: next })}
        disabled={disabled}
        disabledReason={disabledReason}
      />

      <View className="flex-row items-center justify-between gap-3">
        <Text>{t('storySettings:generation.suggestionCount')}</Text>
        <Stepper
          testID="suggestion-count"
          value={suggestionCount}
          min={SUGGESTION_COUNT_MIN}
          max={SUGGESTION_COUNT_MAX}
          onChange={(next) => onChange({ ...value, suggestionCount: next })}
          label={t('storySettings:generation.suggestionCount')}
          decrementLabel={t('storySettings:generation.countDecrement')}
          incrementLabel={t('storySettings:generation.countIncrement')}
          disabled={disabled || !suggestionsEnabled}
          disabledReason={disabled ? disabledReason : undefined}
        />
      </View>
    </>
  )
}
