// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react'
import type { ReactNode } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { TextClassContext } from '@/components/ui/text'

import { ActionIdChip } from './action-id-chip'
import { PulseDot } from './pulse-dot.native'
import { HubTabBadge } from './tab-badge'

const captured = vi.hoisted(() => ({
  pressable: undefined as Record<string, unknown> | undefined,
  animated: undefined as Record<string, unknown> | undefined,
  progress: undefined as { value: unknown } | undefined,
  initial: undefined as number | undefined,
  animatedStyle: undefined as (() => unknown) | undefined,
  cancelAnimation: vi.fn(),
}))

// What Android gets and a story can't see: RN Web drops these props before the DOM.
vi.mock('react-native', async (importOriginal) => {
  const rn = await importOriginal<object>()
  return {
    ...rn,
    View: (props: {
      children?: ReactNode
      className?: string
      role?: string
      accessible?: boolean
      collapsable?: boolean
      accessibilityLabel?: string
      'aria-label'?: string
    }) => (
      <div
        role={props.role}
        aria-label={props['aria-label'] ?? props.accessibilityLabel}
        className={props.className}
        data-accessible={props.accessible}
        data-collapsable={props.collapsable}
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
// Resolved for Android, where the slack is a hair space; the module reads the platform as it loads.
vi.mock('@/components/ui/android-label-slack', () => ({ LABEL_SLACK: '\u200A' }))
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
      captured.initial = initial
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
const route = vi.hoisted(() => ({ focused: true }))
vi.mock('@/hooks/use-is-route-focused', () => ({ useIsRouteFocused: () => route.focused }))
vi.mock('@/lib/density', () => ({ useDensity: () => ({ resolved: 'compact' }) }))
// Stubbed: these ship JSX the unit bundler can't load.
vi.mock('lucide-react-native', () => ({ AlertCircle: null, AlertTriangle: null }))
vi.mock('@/components/ui/icon', () => ({ Icon: () => null }))
vi.mock('@/components/ui/chip', () => ({
  Chip: ({ children }: { children: ReactNode }) => children,
}))
vi.mock('@/components/ui/tag', () => ({
  Tag: ({ children }: { children: ReactNode }) => children,
}))
vi.mock('@/components/ui/text', async () => {
  const { createContext } = await import('react')
  return {
    Text: ({ children }: { children: ReactNode }) => children,
    TextClassContext: createContext<string | undefined>(undefined),
  }
})

const ACTION_ID = 'act_3f9a2c11-5b7e-4c2d-9a8e-1f2b3c4d5e6f'

afterEach(() => {
  cleanup()
  route.focused = true
  captured.pressable = undefined
  captured.animated = undefined
  captured.progress = undefined
  captured.initial = undefined
  captured.animatedStyle = undefined
  captured.cancelAnimation.mockClear()
})

describe('PulseDot on native', () => {
  // Fabric flattens a View that carries only a role, a label and layout classes.
  // Inside a row's trigger an `accessible` mark is its own focus stop, and leaves the row's name.
  it('keeps its label on a node that is no focus stop', () => {
    render(<PulseDot size="md" accessibilityLabel="Call in flight" />)

    const dot = screen.getByRole('img', { name: 'Call in flight' })
    expect(dot.dataset.collapsable).toBe('false')
    expect(dot.dataset.accessible).toBeUndefined()
  })

  it.each([
    ['sm', 'size-[8px]'],
    ['md', 'size-[15px]'],
  ] as const)('styles the animated view by style alone at size %s', (size, sizeClass) => {
    render(<PulseDot size={size} accessibilityLabel="Call in flight" />)

    expect(Object.keys(captured.animated ?? {}).sort()).toEqual(['children', 'style'])
    expect(captured.animated?.style).toEqual({ opacity: 0.4 })
    const dot = screen.getByRole('img').querySelector('[data-animated] > div')
    expect(dot?.className.split(' ').sort()).toEqual(['bg-fg-muted', 'rounded-full', sizeClass])
  })

  it("takes the primary fill on an open row's header, as its text does", () => {
    render(
      <TextClassContext.Provider value="text-fg-primary">
        <PulseDot size="md" accessibilityLabel="Call in flight" />
      </TextClassContext.Provider>,
    )

    const dot = screen.getByRole('img').querySelector('[data-animated] > div')
    expect(dot?.className.split(' ')).toContain('bg-fg-primary')
    expect(dot?.className.split(' ')).not.toContain('bg-fg-muted')
  })

  it('loops there and back every 1.5 s, ease-in-out, without end', () => {
    render(<PulseDot size="sm" accessibilityLabel="Call in flight" />)

    expect(captured.progress?.value).toEqual({
      repeat: {
        animation: { timing: { toValue: 0, duration: 750, easing: 'inOut(ease)' } },
        reps: -1,
        reverse: true,
      },
    })
  })

  // Under reduce motion Reanimated holds an endless reversed repeat at the value it started from.
  it('rests at full opacity when the loop is held at its start', () => {
    render(<PulseDot size="sm" accessibilityLabel="Call in flight" />)

    captured.progress!.value = captured.initial
    expect(captured.animatedStyle?.()).toMatchObject({ opacity: 1 })
  })

  it('runs opacity 0.4 to 1 and scale 1 to 1.05', () => {
    render(<PulseDot size="sm" accessibilityLabel="Call in flight" />)
    const { progress, animatedStyle } = captured

    progress!.value = 0
    expect(animatedStyle?.()).toEqual({ opacity: 0.4, transform: [{ scale: 1 }] })
    progress!.value = 1
    expect(animatedStyle?.()).toEqual({ opacity: 1, transform: [{ scale: 1.05 }] })
  })

  it('rests while another screen covers it, then loops from full again', () => {
    const dot = <PulseDot size="sm" accessibilityLabel="Call in flight" />
    const { rerender } = render(dot)
    const looping = captured.progress?.value
    const written: unknown[] = []
    Object.defineProperty(captured.progress, 'value', { set: (value) => written.push(value) })

    route.focused = false
    rerender(<PulseDot size="sm" accessibilityLabel="Call in flight " />)
    expect(captured.cancelAnimation).toHaveBeenCalledTimes(1)
    expect(written).toEqual([])

    route.focused = true
    rerender(dot)
    expect(written).toEqual([1, looping])
  })

  it('cancels the loop on unmount', () => {
    const { unmount } = render(<PulseDot size="sm" accessibilityLabel="Call in flight" />)
    expect(captured.cancelAnimation).not.toHaveBeenCalled()

    unmount()

    expect(captured.cancelAnimation).toHaveBeenCalledTimes(1)
    expect(captured.cancelAnimation.mock.calls[0][0]).toBe(captured.progress)
  })
})

describe('HubTabBadge on native', () => {
  it("keeps a tab's spoken severity on a node that is no focus stop", () => {
    render(<HubTabBadge tab="calls" count={42} tone="danger" />)

    const badge = screen.getByRole('img', { name: '42, errors present' })
    expect(badge.dataset.collapsable).toBe('false')
    expect(badge.dataset.accessible).toBeUndefined()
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

  // Android can wrap the last character of a text sized to its content out of view.
  it('ends the short id in a hair of slack', () => {
    const { container } = render(<ActionIdChip actionId={ACTION_ID} />)

    expect(container.textContent).toBe('3f9a2c\u200A')
  })

  it('gives a pressable chip the chip hit slop for the density', () => {
    render(<ActionIdChip actionId={ACTION_ID} onPress={() => {}} />)

    expect(captured.pressable?.hitSlop).toEqual({ top: 6, bottom: 6, left: 4, right: 4 })
  })

  it('hands a pressable chip its hint', () => {
    render(<ActionIdChip actionId={ACTION_ID} onPress={() => {}} hint="The run has aged out" />)

    expect(captured.pressable?.accessibilityHint).toBe('The run has aged out')
  })
})
