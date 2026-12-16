import { useState, type ReactElement, type ReactNode } from 'react'
import { View } from 'react-native'

import { useTier } from '@/hooks/use-tier'
import { t } from '@/lib/i18n'

import { Input } from './input'
import { ReasonTooltip } from './reason-tooltip'
import {
  commitSliderText,
  formatSliderValue,
  isPastRange,
  snapToStep,
  thumbValueOf,
} from './slider-value'
import { Text } from './text'

export type SliderProps = {
  value: number | undefined
  onValueChange: (next: number | undefined) => void
  min: number
  max: number
  step: number
  allowPastRange?: boolean
  placeholder?: string
  /** Accessible name of both the track and the input. */
  label: string
  disabled?: boolean
  disabledReason?: string
  'aria-invalid'?: boolean
  /** On the row; the track takes `<testID>-track` and the input `<testID>-input`. */
  testID?: string
}

/** What a platform's track draws; the row owns the value and the typed text. */
export type SliderTrackProps = {
  thumb: number
  min: number
  max: number
  step: number
  /** Unset: the fill is muted and the thumb rests at `min`. */
  muted: boolean
  disabled: boolean
  label: string
  /** Read out in place of the thumb's number while unset. */
  valueText: string | undefined
  onTrackChange: (raw: number) => void
  testID: string | undefined
}

// app-settings.md → Mobile expression; the tier stands in for the container (forms.md →
// Implementation note).
const WIDE_INPUT_STYLE = { width: 80 } as const
const NARROW_INPUT_STYLE = { width: 54 } as const

export function SliderField({
  value,
  onValueChange,
  min,
  max,
  step,
  allowPastRange = false,
  placeholder,
  label,
  disabled = false,
  disabledReason,
  'aria-invalid': ariaInvalid,
  testID,
  renderTrack,
}: SliderProps & { renderTrack: (track: SliderTrackProps) => ReactNode }): ReactElement {
  const wide = useTier() === 'desktop'
  // The text typed since the last commit; null shows the value.
  const [typed, setTyped] = useState<string | null>(null)
  const bounds = { min, max, allowPastRange }
  const showMark = allowPastRange && isPastRange(value, bounds)

  const report = (next: number | undefined) => {
    if (next !== value) onValueChange(next)
  }
  const handleChangeText = (text: string) => {
    setTyped(text)
    report(commitSliderText(text, value, bounds))
  }
  // A focus that types nothing commits nothing: a stored value past the range stays as stored.
  const commitTyped = () => {
    if (typed === null) return
    setTyped(null)
    report(commitSliderText(typed, value, bounds))
  }
  const handleTrackChange = (raw: number) => {
    setTyped(null)
    report(snapToStep(raw, { min, step }))
  }

  return (
    <ReasonTooltip reason={disabled ? disabledReason : undefined}>
      <View testID={testID} className="flex-row items-center gap-2">
        <View className="min-w-0 flex-1 justify-center">
          {renderTrack({
            thumb: thumbValueOf(value, bounds),
            min,
            max,
            step,
            muted: value === undefined,
            disabled,
            label,
            valueText: value === undefined ? placeholder : undefined,
            onTrackChange: handleTrackChange,
            testID: testID === undefined ? undefined : `${testID}-track`,
          })}
        </View>
        <Input
          testID={testID === undefined ? undefined : `${testID}-input`}
          value={typed ?? formatSliderValue(value)}
          onChangeText={handleChangeText}
          onBlur={commitTyped}
          onSubmitEditing={commitTyped}
          placeholder={placeholder}
          aria-label={label}
          aria-invalid={ariaInvalid}
          accessibilityHint={disabled ? disabledReason : undefined}
          editable={!disabled}
          keyboardType="decimal-pad"
          autoCorrect={false}
          className="px-1.5 text-right"
          style={wide ? WIDE_INPUT_STYLE : NARROW_INPUT_STYLE}
        />
        <View aria-hidden={!showMark} className={showMark ? undefined : 'opacity-0'}>
          <Text size="xs" variant="secondary">
            {t('common:slider.custom')}
          </Text>
        </View>
      </View>
    </ReasonTooltip>
  )
}
