// @vitest-environment jsdom
import { cleanup, render } from '@testing-library/react'
import { Text, type PressableProps } from 'react-native'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { Button } from './button'

const pressable = vi.hoisted(() => ({ props: undefined as PressableProps | undefined }))
const platform = vi.hoisted(() => ({ OS: 'web' }))

// RN Web drops accessibilityState, so the props Button hands Pressable are what native would read.
vi.mock('react-native', async (importOriginal) => {
  const rn = await importOriginal<{ Platform: object }>()
  return {
    ...rn,
    Platform: {
      ...rn.Platform,
      get OS() {
        return platform.OS
      },
    },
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
  platform.OS = 'web'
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

describe('a destructive button', () => {
  // lib/themes/core/state-contrast.test.ts works a filled control's label at this dim.
  it('dims to 90% under hover and press', () => {
    render(<Button variant="destructive" />)
    const classes = (pressable.props as { className: string }).className.split(' ')
    expect(classes).toContain('hover:opacity-90')
    expect(classes).toContain('active:opacity-90')
  })
})

describe("Button's native label", () => {
  it('reads its text children on native, so Android can clear busy once it loads', () => {
    platform.OS = 'android'
    render(
      <Button loading={false}>
        <Text>{3}</Text>
        <Text>{' more '}</Text>
        <Text>models</Text>
      </Button>,
    )
    expect(pressable.props?.accessibilityLabel).toBe('3 more models')
  })

  it('keeps a label the consumer passes', () => {
    platform.OS = 'android'
    render(
      <Button accessibilityLabel="Finish setup">
        <Text>Finish</Text>
      </Button>,
    )
    expect(pressable.props?.accessibilityLabel).toBe('Finish setup')
  })

  it('derives none where an aria-label names it, or it shows no text, or on web', () => {
    platform.OS = 'android'
    render(
      <Button aria-label="Refresh">
        <Text>↻</Text>
      </Button>,
    )
    expect(pressable.props?.accessibilityLabel).toBeUndefined()
    cleanup()
    render(<Button>{null}</Button>)
    expect(pressable.props?.accessibilityLabel).toBeUndefined()
    cleanup()
    platform.OS = 'web'
    render(
      <Button>
        <Text>Save</Text>
      </Button>,
    )
    expect(pressable.props?.accessibilityLabel).toBeUndefined()
  })
})
