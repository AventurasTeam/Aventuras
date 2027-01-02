import { useLayoutEffect, useRef, useState, type ComponentType, type ReactElement } from 'react'
import { View } from 'react-native'

import { useTier } from '@/hooks/use-tier'
import { t } from '@/lib/i18n'

import { Input } from './input'
import { ReasonTooltip } from './reason-tooltip'
import {
  commitSliderText,
  formatSliderValue,
  isPastRange,
  sliderValueText,
  snapToStep,
  thumbValueOf,
  type SliderComma,
} from './slider-value'
import { Text } from './text'

export type SliderProps = {
  /** Typed text shows only while the host echoes back the value it reported, else this shows. */
  value: number | undefined
  onValueChange: (next: number | undefined) => void
  min: number
  max: number
  step: number
  allowPastRange?: boolean
  /** How a typed comma reads; `'thousands'` suits a whole-number field. Defaults to `'decimal'`. */
  comma?: SliderComma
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
  /** The disabled reason while disabled; native reads it out, web's row tooltip shows it. */
  hint: string | undefined
  /** Read out in place of the thumb's number, which pins a value past the range; see sliderValueText. */
  valueText: string | undefined
  onTrackChange: (raw: number) => void
  testID: string | undefined
}

/** Text typed since the last commit, the value it reported, and the value before typing began. */
type TypedDraft = { text: string; value: number | undefined; before: number | undefined }

// app-settings.md → Mobile expression; the tier stands in for the container (forms.md →
// Implementation note).
const WIDE_INPUT_STYLE = { width: 80 } as const
const NARROW_INPUT_STYLE = { width: 60 } as const

export function SliderField({
  value,
  onValueChange,
  min,
  max,
  step,
  allowPastRange = false,
  comma = 'decimal',
  placeholder,
  label,
  disabled = false,
  disabledReason,
  'aria-invalid': ariaInvalid,
  testID,
  Track,
}: SliderProps & { Track: ComponentType<SliderTrackProps> }): ReactElement {
  const wide = useTier() === 'desktop'
  // A host that moves the value elsewhere (a native Discard tap leaves the input focused) makes
  // the draft stale: the value shows.
  const [draft, setDraft] = useState<TypedDraft | null>(null)
  const typed = draft !== null && draft.value === value ? draft : null
  const bounds = { min, max, allowPastRange }
  const hint = disabled ? disabledReason : undefined
  const showMark = allowPastRange && isPastRange(value, bounds)

  // On Android two events can come before a redraw: the second has to be held against what the
  // first reported, and `value` is still the one drawn. Against both, as a host's reset in the same
  // redraw leaves no change of `value` to set the ref back by.
  const reported = useRef(value)
  useLayoutEffect(() => {
    reported.current = value
  }, [value])
  const report = (next: number | undefined) => {
    if (next === value && next === reported.current) return
    reported.current = next
    onValueChange(next)
  }
  const handleChangeText = (text: string) => {
    const next = commitSliderText(text, reported.current, bounds, comma)
    setDraft({ text, value: next, before: typed === null ? value : typed.before })
    report(next)
  }
  // A focus that types nothing commits nothing: a stored value past the range stays as stored.
  // Text that doesn't parse restores the value from before typing, not a prefix a keystroke sent.
  const commitTyped = () => {
    setDraft(null)
    // A key or a step since this draft was drawn has the last word.
    if (typed === null || typed.value !== reported.current) return
    report(commitSliderText(typed.text, typed.before, bounds, comma))
  }
  const handleTrackChange = (raw: number) => {
    setDraft(null)
    report(snapToStep(raw, { min, step }))
  }

  return (
    <ReasonTooltip reason={hint}>
      <View testID={testID} className="flex-row items-center gap-2">
        <View className="min-w-0 flex-1 justify-center">
          <Track
            thumb={thumbValueOf(value, bounds)}
            min={min}
            max={max}
            step={step}
            muted={value === undefined}
            disabled={disabled}
            label={label}
            hint={hint}
            valueText={sliderValueText(value, placeholder)}
            onTrackChange={handleTrackChange}
            testID={testID === undefined ? undefined : `${testID}-track`}
          />
        </View>
        <Input
          testID={testID === undefined ? undefined : `${testID}-input`}
          value={typed === null ? formatSliderValue(value) : typed.text}
          onChangeText={handleChangeText}
          onBlur={commitTyped}
          onSubmitEditing={commitTyped}
          placeholder={placeholder}
          aria-label={label}
          aria-invalid={ariaInvalid}
          accessibilityHint={hint}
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
