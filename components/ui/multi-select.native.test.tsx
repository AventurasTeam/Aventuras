// @vitest-environment jsdom
import { cleanup, render } from '@testing-library/react'
import type { ComponentProps, ReactElement, ReactNode } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import type { Tier } from '@/hooks/use-tier'

import { MultiSelect, MultiSelectList } from './multi-select'

// RN Web drops hitSlop and className before the DOM, so this pins what a Pressable is handed.
const press = vi.hoisted(() => ({
  props: undefined as Record<string, unknown> | undefined,
  all: [] as Record<string, unknown>[],
}))
const layout = vi.hoisted(() => ({ tier: 'phone' as Tier }))
// This project resolves react-native to RN Web, so the native branch needs its platform pinned.
vi.mock('react-native', async (importOriginal) => {
  const rn = await importOriginal<{ Platform: object }>()
  return {
    ...rn,
    Platform: { ...rn.Platform, OS: 'android', select: () => undefined },
    Pressable: (props: Record<string, unknown>) => {
      press.props = props
      press.all.push(props)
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
vi.mock('@/components/ui/popover', async () => {
  const { cloneElement } = await import('react')
  type TriggerProps = { disabled?: boolean; children: ReactElement<{ disabled?: boolean }> }
  return {
    Popover: ({ children }: { children: ReactNode }) => children,
    // `asChild`, as the real one: its `disabled` lands on the child.
    PopoverTrigger: ({ disabled, children }: TriggerProps) => cloneElement(children, { disabled }),
    PopoverContent: () => null,
  }
})
vi.mock('@/components/ui/text', () => ({ Text: () => null }))

afterEach(() => {
  cleanup()
  press.props = undefined
  press.all = []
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

  // `disabledReason` is why the host disabled it, and this host didn't.
  it("keeps the host's reason to itself with nothing to pick", () => {
    expect(draw({ options: [] })?.accessibilityHint).toBeUndefined()
  })

  // The state is what it says; `disabled` is what stops the press that would open it.
  it('is disabled with nothing to pick, and says so', () => {
    for (const [options, disabled] of [
      [[{ value: 'failed' }], false],
      [[], true],
    ] as const) {
      const trigger = draw({ options })
      expect(trigger?.disabled).toBe(disabled)
      expect(trigger?.accessibilityState).toMatchObject({ disabled })
    }
  })
})

describe("the list's Select all and Clear all", () => {
  // One height: a min-height over a shorter one is left out of the header's own size (select.tsx).
  it.each([
    ['take the phone floor as their height in a Sheet', true, 'h-touch'],
    ['keep the dense height out of one', false, 'h-control-xs'],
  ] as const)('%s', (_name, insideSheet, height) => {
    render(
      <MultiSelectList
        insideSheet={insideSheet}
        scroll="none"
        options={[{ value: 'failed' }]}
        selected={[]}
        onChange={() => {}}
      />,
    )

    const bulk = press.all.filter((props) => props.accessibilityRole === 'button')
    expect(bulk).toHaveLength(2)
    for (const { className } of bulk)
      expect(
        String(className)
          .split(' ')
          .filter((name) => /^(min-|max-)?h-/.test(name)),
      ).toEqual([height])
  })
})
