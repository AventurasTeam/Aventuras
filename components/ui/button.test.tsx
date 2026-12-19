// @vitest-environment jsdom
import { cleanup, render } from '@testing-library/react'
import type { PressableProps } from 'react-native'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { Button } from './button'

const pressable = vi.hoisted(() => ({ props: undefined as PressableProps | undefined }))

// RN Web drops accessibilityState, so the props Button hands Pressable are what native would read.
vi.mock('react-native', async (importOriginal) => {
  const rn = await importOriginal<object>()
  return {
    ...rn,
    Pressable: (props: PressableProps) => {
      pressable.props = props
      return null
    },
  }
})
// Stubbed: each ships JSX or Flow the unit bundler can't load, and Pressable renders no child here.
vi.mock('@rn-primitives/slot', () => ({ Slot: null }))
vi.mock('@/components/ui/spinner', () => ({ Spinner: () => null }))

afterEach(() => {
  cleanup()
  pressable.props = undefined
})

describe("Button's accessibility state", () => {
  it('says not busy while idle, rather than leaving busy out', () => {
    render(<Button />)
    expect(pressable.props?.accessibilityState).toEqual({ disabled: false, busy: false })
  })

  it('says busy while loading', () => {
    render(<Button loading />)
    expect(pressable.props?.accessibilityState).toEqual({ disabled: true, busy: true })
  })

  it('says not busy while disabled without loading', () => {
    render(<Button disabled />)
    expect(pressable.props?.accessibilityState).toEqual({ disabled: true, busy: false })
  })
})
