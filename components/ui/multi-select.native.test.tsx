// @vitest-environment jsdom
import { cleanup, render } from '@testing-library/react'
import type { ComponentProps, ReactNode } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import type { Tier } from '@/hooks/use-tier'

import { MultiSelect } from './multi-select'

// RN Web drops hitSlop before the DOM, so this pins what the trigger hands its Pressable.
const press = vi.hoisted(() => ({ props: undefined as Record<string, unknown> | undefined }))
const layout = vi.hoisted(() => ({ tier: 'phone' as Tier }))
// This project resolves react-native to RN Web, so the native branch needs its platform pinned.
vi.mock('react-native', async (importOriginal) => {
  const rn = await importOriginal<{ Platform: object }>()
  return {
    ...rn,
    Platform: { ...rn.Platform, OS: 'android', select: () => undefined },
    Pressable: (props: Record<string, unknown>) => {
      press.props = props
      return null
    },
  }
})
vi.mock('@/hooks/use-tier', () => ({ useTier: () => layout.tier }))
vi.mock('@/lib/density', () => ({ useDensity: () => ({ resolved: 'compact' }) }))
// Stubbed: each ships JSX or native code the unit bundler can't load, and none is under test.
vi.mock('react-native-gesture-handler', () => ({ ScrollView: () => null }))
vi.mock('@rn-primitives/popover', () => ({}))
vi.mock('lucide-react-native', () => ({ ChevronDown: null }))
vi.mock('@/components/ui/checkbox', () => ({ Checkbox: () => null }))
vi.mock('@/components/ui/icon', () => ({ Icon: () => null }))
vi.mock('@/components/ui/scroll-component', () => ({ ContextScrollView: () => null }))
vi.mock('@/components/ui/sheet', () => ({ Sheet: () => null, SheetContent: () => null }))
vi.mock('@/components/ui/popover', () => ({
  Popover: ({ children }: { children: ReactNode }) => children,
  PopoverTrigger: ({ children }: { children: ReactNode }) => children,
  PopoverContent: () => null,
}))
vi.mock('@/components/ui/text', () => ({ Text: () => null }))

afterEach(() => {
  cleanup()
  press.props = undefined
})

describe("the MultiSelect trigger's tap target", () => {
  // Phone opens a Sheet and tablet a Popover, each from a trigger of its own.
  it.each(['phone', 'tablet'] as const)('takes the chip hit slop on a %s', (tier) => {
    layout.tier = tier
    render(
      <MultiSelect
        prefix="State"
        options={[{ value: 'failed' }]}
        selected={[]}
        onChange={() => {}}
      />,
    )

    expect(press.props?.accessibilityLabel).toBe('State: none')
    expect(press.props?.hitSlop).toEqual({ top: 6, bottom: 6, left: 4, right: 4 })
  })
})

describe.each(['phone', 'tablet'] as const)('the MultiSelect trigger on a %s', (tier) => {
  const draw = (props: Partial<ComponentProps<typeof MultiSelect>>) => {
    layout.tier = tier
    render(
      <MultiSelect
        prefix="State"
        options={[{ value: 'failed' }]}
        selected={[]}
        onChange={() => {}}
        disabledReason="Capture is off"
        {...props}
      />,
    )
    return press.props
  }

  it('speaks why it is disabled, as a hint', () => {
    expect(draw({ disabled: true })?.accessibilityHint).toBe('Capture is off')
  })

  it('has no hint while it is live', () => {
    expect(draw({})?.accessibilityHint).toBeUndefined()
  })

  it('is disabled with nothing to pick', () => {
    expect(draw({})?.accessibilityState).toMatchObject({ disabled: false })
    expect(draw({ options: [] })?.accessibilityState).toMatchObject({ disabled: true })
  })
})
