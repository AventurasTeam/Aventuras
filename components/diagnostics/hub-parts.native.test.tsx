// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react'
import type { ReactNode } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { ActionIdChip } from './action-id-chip'
import { PulseDot } from './pulse-dot.native'

const captured = vi.hoisted(() => ({
  pressable: undefined as Record<string, unknown> | undefined,
  animated: undefined as Record<string, unknown> | undefined,
  progress: undefined as { value: unknown } | undefined,
  animatedStyle: undefined as (() => unknown) | undefined,
  cancelAnimation: vi.fn(),
}))

// What Android gets and a story can't see: RN Web drops `accessible`, `hitSlop` and `className`.
vi.mock('react-native', async (importOriginal) => {
  const rn = await importOriginal<object>()
  return {
    ...rn,
    View: (props: {
      children?: ReactNode
      className?: string
      role?: string
      accessible?: boolean
      accessibilityLabel?: string
    }) => (
      <div
        role={props.role}
        aria-label={props.accessibilityLabel}
        className={props.className}
        data-accessible={props.accessible}
      >
        {props.children}
      </div>
    ),
    Pressable: (props: Record<string, unknown>) => {
      captured.pressable = props
      return null
    },
  }
})
vi.mock('react-native-reanimated', async () => {
  const { useState } = await import('react')
  return {
    default: {
      View: (props: { children?: ReactNode }) => {
        captured.animated = props
        return <div data-animated>{props.children}</div>
      },
    },
    Easing: { ease: 'ease', inOut: (easing: string) => `inOut(${easing})` },
    useSharedValue: (initial: number) => {
      const [shared] = useState<{ value: unknown }>(() => ({ value: initial }))
      captured.progress = shared
      return shared
    },
    useAnimatedStyle: (updater: () => unknown) => {
      captured.animatedStyle = updater
      return { opacity: 0.4 }
    },
    withTiming: (toValue: number, config: object) => ({ timing: { toValue, ...config } }),
    withRepeat: (animation: object, reps: number, reverse: boolean) => ({
      repeat: { animation, reps, reverse },
    }),
    cancelAnimation: captured.cancelAnimation,
  }
})
vi.mock('@/lib/density', () => ({ useDensity: () => ({ resolved: 'compact' }) }))
// Stubbed: Chip and Text ship JSX the unit bundler can't load.
vi.mock('@/components/ui/chip', () => ({
  Chip: ({ children }: { children: ReactNode }) => children,
}))
vi.mock('@/components/ui/text', () => ({
  Text: ({ children }: { children: ReactNode }) => children,
}))

const ACTION_ID = 'act_3f9a2c11-5b7e-4c2d-9a8e-1f2b3c4d5e6f'

afterEach(() => {
  cleanup()
  captured.pressable = undefined
  captured.animated = undefined
  captured.progress = undefined
  captured.animatedStyle = undefined
  captured.cancelAnimation.mockClear()
})

describe('PulseDot on native', () => {
  // Fabric flattens a View that carries only a role, a label and layout classes.
  it('is one accessible image named by the caller', () => {
    render(<PulseDot size="md" accessibilityLabel="Call in flight" />)

    expect(screen.getByRole('img', { name: 'Call in flight' }).dataset.accessible).toBe('true')
  })

  it.each([
    ['sm', 'size-2'],
    ['md', 'size-[15px]'],
  ] as const)('styles the animated view by style alone at size %s', (size, sizeClass) => {
    render(<PulseDot size={size} accessibilityLabel="Call in flight" />)

    expect(Object.keys(captured.animated ?? {}).sort()).toEqual(['children', 'style'])
    expect(captured.animated?.style).toEqual({ opacity: 0.4 })
    const dot = screen.getByRole('img').querySelector('[data-animated] > div')
    expect(dot?.className.split(' ').sort()).toEqual(['bg-fg-muted', 'rounded-full', sizeClass])
  })

  it('loops there and back every 1.5 s, ease-in-out, without end', () => {
    render(<PulseDot size="sm" accessibilityLabel="Call in flight" />)

    expect(captured.progress?.value).toEqual({
      repeat: {
        animation: { timing: { toValue: 1, duration: 750, easing: 'inOut(ease)' } },
        reps: -1,
        reverse: true,
      },
    })
  })

  it('runs opacity 0.4 to 1 and scale 1 to 1.05', () => {
    render(<PulseDot size="sm" accessibilityLabel="Call in flight" />)
    const { progress, animatedStyle } = captured

    progress!.value = 0
    expect(animatedStyle?.()).toEqual({ opacity: 0.4, transform: [{ scale: 1 }] })
    progress!.value = 1
    expect(animatedStyle?.()).toEqual({ opacity: 1, transform: [{ scale: 1.05 }] })
  })

  it('cancels the loop on unmount', () => {
    const { unmount } = render(<PulseDot size="sm" accessibilityLabel="Call in flight" />)
    expect(captured.cancelAnimation).not.toHaveBeenCalled()

    unmount()

    expect(captured.cancelAnimation).toHaveBeenCalledTimes(1)
    expect(captured.cancelAnimation.mock.calls[0][0]).toBe(captured.progress)
  })
})

describe('ActionIdChip on native', () => {
  it.each([
    ['a static chip', ACTION_ID, `Turn ${ACTION_ID}`],
    ['the empty placeholder', undefined, 'No turn'],
  ])('keeps %s as one accessible image', (_, actionId, name) => {
    render(<ActionIdChip actionId={actionId} />)

    expect(screen.getByRole('img', { name }).dataset.accessible).toBe('true')
  })

  it('gives a pressable chip the chip hit slop for the density', () => {
    render(<ActionIdChip actionId={ACTION_ID} onPress={() => {}} />)

    expect(captured.pressable?.hitSlop).toEqual({ top: 6, bottom: 6, left: 4, right: 4 })
  })
})
