import type { ChangeEvent, ReactElement } from 'react'

import { cn } from '@/lib/utils'

import { SliderField, type SliderProps, type SliderTrackProps } from './slider-field'

export type { SliderProps } from './slider-field'

export function Slider(props: SliderProps): ReactElement {
  return <SliderField {...props} renderTrack={(track) => <RangeTrack {...track} />} />
}

// A native range input brings Tab focus, arrow-key steps and the slider role; only its look changes.
const THUMB_CLASSES = [
  '[&::-webkit-slider-thumb]:size-4',
  '[&::-webkit-slider-thumb]:appearance-none',
  '[&::-webkit-slider-thumb]:rounded-full',
  '[&::-webkit-slider-thumb]:border-2',
  '[&::-webkit-slider-thumb]:border-bg-base',
].join(' ')

function RangeTrack({
  thumb,
  min,
  max,
  step,
  muted,
  disabled,
  label,
  valueText,
  onTrackChange,
  testID,
}: SliderTrackProps): ReactElement {
  const filled = max > min ? ((thumb - min) / (max - min)) * 100 : 0
  const trackStyle = {
    background: `linear-gradient(to right, var(--accent) ${filled}%, var(--border) ${filled}%)`,
  }
  return (
    <input
      type="range"
      min={min}
      max={max}
      step={step}
      value={thumb}
      disabled={disabled}
      aria-label={label}
      aria-valuemin={min}
      aria-valuemax={max}
      aria-valuenow={thumb}
      aria-valuetext={valueText}
      data-testid={testID}
      onChange={(event: ChangeEvent<HTMLInputElement>) =>
        onTrackChange(event.currentTarget.valueAsNumber)
      }
      className={cn(
        'h-1.5 w-full cursor-pointer appearance-none rounded-full outline-none focus-visible:ring-2 focus-visible:ring-focus-ring',
        THUMB_CLASSES,
        muted ? '[&::-webkit-slider-thumb]:bg-fg-muted' : '[&::-webkit-slider-thumb]:bg-accent',
        disabled && 'cursor-not-allowed opacity-50',
      )}
      style={trackStyle}
    />
  )
}
