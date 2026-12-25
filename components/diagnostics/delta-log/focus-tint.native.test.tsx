// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react'
import type { ReactNode } from 'react'
import { StyleSheet } from 'react-native'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { FocusTint } from './focus-tint.native'

type TintTheme = { mode: 'light' } | { mode: 'dark'; landedTintShare: number }

const captured = vi.hoisted(() => ({
  animated: undefined as Record<string, unknown> | undefined,
  opacity: undefined as { value: unknown } | undefined,
  initial: undefined as number | undefined,
  animatedStyle: undefined as (() => unknown) | undefined,
  cancelAnimation: vi.fn(),
  theme: { mode: 'light' } as TintTheme,
}))

vi.mock('react-native', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  View: ({ className, children }: { className?: string; children?: ReactNode }) => (
    <div className={className}>{children}</div>
  ),
}))
vi.mock('react-native-reanimated', async () => {
  const { useState } = await import('react')
  return {
    default: {
      View: (props: { children?: ReactNode }) => {
        captured.animated = props
        return <div data-testid="animated">{props.children}</div>
      },
    },
    Easing: { ease: 'ease', out: (easing: string) => `out(${easing})` },
    ReduceMotion: { Never: 'never' },
    useSharedValue: (initial: number) => {
      const [shared] = useState<{ value: unknown }>(() => ({ value: initial }))
      captured.initial = initial
      captured.opacity = shared
      return shared
    },
    useAnimatedStyle: (updater: () => unknown) => {
      captured.animatedStyle = updater
      return { opacity: 0.5 }
    },
    withTiming: (toValue: number, config: object) => ({ toValue, ...config }),
    cancelAnimation: captured.cancelAnimation,
  }
})
vi.mock('@/lib/themes', () => ({ useTheme: () => ({ theme: captured.theme }) }))

afterEach(() => {
  cleanup()
  captured.animated = undefined
  captured.opacity = undefined
  captured.initial = undefined
  captured.animatedStyle = undefined
  captured.cancelAnimation.mockClear()
  captured.theme = { mode: 'light' }
})

const tint = (active: boolean) => (
  <FocusTint active={active}>
    <span>row</span>
  </FocusTint>
)

describe('FocusTint on native', () => {
  it('draws the row alone while inactive', () => {
    render(tint(false))
    expect(screen.queryByTestId('animated')).toBeNull()
    expect(screen.getByText('row')).toBeDefined()
  })

  it('fades to clear over 1.5 s, ease-out, under reduced motion too', () => {
    render(tint(true))
    expect(captured.opacity?.value).toEqual({
      toValue: 0,
      duration: 1500,
      easing: 'out(ease)',
      reduceMotion: 'never',
    })
    captured.opacity!.value = 0.3
    expect(captured.animatedStyle?.()).toEqual({ opacity: 0.3 })
  })

  it.each<[TintTheme, number]>([
    [{ mode: 'light' }, 1],
    [{ mode: 'dark', landedTintShare: 0.22 }, 0.22],
  ])("starts at the theme's landed tint (%o)", (theme, share) => {
    captured.theme = theme
    render(tint(true))
    expect(captured.initial).toBe(share)
  })

  // NativeWind drops a className on Animated.View: the colour has to sit on the inner View.
  it('styles the animated layer by style alone, taking no touches, over the whole row', () => {
    render(tint(true))
    expect(captured.animated).not.toHaveProperty('className')
    expect(captured.animated?.style).toContainEqual(StyleSheet.absoluteFill)
    expect(captured.animated?.style).toContainEqual({ pointerEvents: 'none' })
    expect(captured.animated?.style).toContainEqual({ opacity: 0.5 })
    const layer = screen.getByTestId('animated')
    // Without flex-1 the colour has no height to show in.
    expect(layer.firstElementChild?.className.split(' ')).toEqual(
      expect.arrayContaining(['flex-1', 'bg-selection-bg']),
    )
    expect(layer.nextElementSibling?.textContent).toBe('row')
  })

  it('cancels the fade when the layer goes', () => {
    const { rerender } = render(tint(true))
    const fading = captured.opacity
    rerender(tint(false))
    expect(captured.cancelAnimation).toHaveBeenCalledTimes(1)
    expect(captured.cancelAnimation).toHaveBeenCalledWith(fading)
  })
})
