import CommunitySlider from '@react-native-community/slider'
import { useRef, type ComponentProps, type ComponentRef, type ReactElement } from 'react'

import { useTheme } from '@/lib/themes'

import { SliderField, type SliderProps, type SliderTrackProps } from './slider-field'

export type { SliderProps } from './slider-field'

export function Slider(props: SliderProps): ReactElement {
  return <SliderField {...props} renderTrack={(track) => <NativeTrack {...track} />} />
}

// The package types `ref` as never null; React fills it only once the slider mounts.
type CommunitySliderRef = ComponentProps<typeof CommunitySlider>['ref']

const TRACK_STYLE = { width: '100%', height: 40 } as const
const DISABLED_TRACK_STYLE = { width: '100%', height: 40, opacity: 0.5 } as const

function NativeTrack({
  thumb,
  min,
  max,
  step,
  muted,
  disabled,
  label,
  hint,
  valueText,
  onTrackChange,
  testID,
}: SliderTrackProps): ReactElement {
  const { theme } = useTheme()
  const ref = useRef<ComponentRef<typeof CommunitySlider>>(null)
  const fill = muted ? theme.colors['--fg-muted'] : theme.colors['--accent']
  return (
    <CommunitySlider
      ref={ref as CommunitySliderRef}
      style={disabled ? DISABLED_TRACK_STYLE : TRACK_STYLE}
      minimumValue={min}
      maximumValue={max}
      step={step}
      value={thumb}
      disabled={disabled}
      onValueChange={onTrackChange}
      minimumTrackTintColor={fill}
      maximumTrackTintColor={theme.colors['--border-strong']}
      thumbTintColor={fill}
      accessibilityLabel={label}
      accessibilityHint={hint}
      // Android clears the whole content description when this goes undefined; a text rebuilds it.
      accessibilityValue={{ text: valueText ?? '' }}
      testID={testID}
    />
  )
}
