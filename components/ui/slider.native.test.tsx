// @vitest-environment jsdom
import { cleanup, render } from '@testing-library/react'
import type { ReactNode } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { Slider } from './slider'

// The package ships native code the unit bundler can't load; what the row hands it is what this
// file pins.
const track = vi.hoisted(() => ({ props: undefined as Record<string, unknown> | undefined }))
vi.mock('@react-native-community/slider', () => ({
  default: (props: Record<string, unknown>) => {
    track.props = props
    return null
  },
}))
vi.mock('@/lib/themes', () => ({ useTheme: () => ({ theme: { colors: {} } }) }))
vi.mock('@/hooks/use-tier', () => ({ useTier: () => 'phone' }))
vi.mock('./text', () => ({ Text: ({ children }: { children: ReactNode }) => children }))

const REASON = 'Not sent to this model'

function renderSlider(props: { disabled: boolean; disabledReason?: string }) {
  render(
    <Slider
      value={0.7}
      onValueChange={() => {}}
      min={0}
      max={2}
      step={0.05}
      label="Temperature"
      {...props}
    />,
  )
  if (track.props === undefined) throw new Error('the row rendered no track')
  return track.props
}

afterEach(() => {
  cleanup()
  track.props = undefined
})

describe('the native track', () => {
  it('reads out the disabled reason as its hint while disabled', () => {
    expect(renderSlider({ disabled: true, disabledReason: REASON }).accessibilityHint).toBe(REASON)
  })

  it('has no hint while enabled, whatever reason it is handed', () => {
    expect(renderSlider({ disabled: false, disabledReason: REASON }).accessibilityHint).toBe(
      undefined,
    )
  })
})
