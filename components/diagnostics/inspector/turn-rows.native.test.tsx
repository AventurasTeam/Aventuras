// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react'
import { cloneElement, type ReactNode } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import type { TurnCapture } from '@/lib/diagnostics'

import { RunRow, TurnRow } from './turn-rows'

// What Android gets and a story can't see: RN Web drops these props before the DOM.
vi.mock('react-native', async (importOriginal) => {
  const rn = await importOriginal<{ Platform: object }>()
  return {
    ...rn,
    Platform: {
      ...rn.Platform,
      OS: 'android',
      select: (spec: Record<string, unknown>) =>
        'android' in spec ? spec.android : 'native' in spec ? spec.native : spec.default,
    },
    View: (props: {
      children?: ReactNode
      role?: string
      accessible?: boolean
      collapsable?: boolean
      accessibilityLabel?: string
      className?: string
    }) => (
      <div
        role={props.role}
        aria-label={props.accessibilityLabel}
        className={props.className}
        data-accessible={props.accessible}
        data-collapsable={props.collapsable}
      >
        {props.children}
      </div>
    ),
    Pressable: ({ children }: { children?: ReactNode }) => (
      <div data-testid="press">{children}</div>
    ),
  }
})
vi.mock('react-native-reanimated', () => ({
  default: { View: ({ children }: { children?: ReactNode }) => <div>{children}</div> },
  FadeIn: { duration: () => undefined },
}))
const tier = vi.hoisted(() => ({ current: 'phone' }))
vi.mock('@/hooks/use-tier', () => ({ useTier: () => tier.current }))
// Stubbed: these ship JSX or reach modules the unit bundler can't load, and no press is made.
vi.mock('lucide-react-native', () => ({ ArrowRight: null, ChevronDown: null, ChevronRight: null }))
vi.mock('@/components/ui/icon', () => ({ Icon: () => null }))
vi.mock('@/components/ui/icon-action', () => ({ IconAction: () => null }))
vi.mock('@/components/ui/chip', () => ({ Chip: () => null }))
vi.mock('@/components/ui/text', async () => {
  const { createContext } = await import('react')
  return {
    Text: ({ children, ellipsizeMode }: { children: ReactNode; ellipsizeMode?: string }) => (
      <span data-cut={ellipsizeMode}>{children}</span>
    ),
    TextClassContext: createContext<string | undefined>(undefined),
  }
})
vi.mock('../row-disclosure', () => ({ TIME_CLASS: '' }))
vi.mock('./press-turns', () => ({ pressTurns: () => {} }))
vi.mock('./turns-slot', () => ({ pushRun: () => {}, selectRun: () => {} }))

const RUN: TurnCapture = {
  actionId: 'act_1',
  kind: 'per-turn',
  branchId: 'br_main',
  startedAt: 0,
  endedAt: 1000,
  outcome: 'completed',
  phaseEvents: [],
}

afterEach(() => {
  cleanup()
  tier.current = 'phone'
})

describe('the turn tree rows on native', () => {
  // Fabric flattens a View that carries only a role, a label and layout classes.
  // Inside a row's press an `accessible` mark is its own focus stop, and leaves the row's name.
  it.each(['completed', 'Selected'])(
    "keeps the '%s' mark on a node that is no focus stop",
    (name) => {
      render(<RunRow run={RUN} selected read={null} />)

      const mark = screen.getByRole('img', { name })
      expect(mark.dataset.collapsable).toBe('false')
      expect(mark.dataset.accessible).toBeUndefined()
    },
  )

  // Android can wrap the last word of a text sized to its content out of view.
  it("gives a header's content-sized texts a hair of slack", () => {
    render(
      <TurnRow
        turn={{ key: 'run:act_1', branchId: 'br_main', anchorEntryId: null, runs: [RUN] }}
        expanded={false}
        selected={false}
        read={null}
      />,
    )

    const label = screen.getByText(/^no entry/)
    expect(label.textContent).toBe('no entry\u200A')
    // At a large font on a narrow phone it is cut, and an entry's number comes last.
    expect(label.dataset.cut).toBe('head')
    expect(screen.getByText(/^1 run/).textContent).toBe('1 run\u200A')
  })

  it("gives a run's short id a hair of slack", () => {
    render(<RunRow run={{ ...RUN, actionId: 'act_a1b2c3d4' }} selected={false} read={null} />)

    expect(screen.getByText('a1b2c3').textContent).toBe('a1b2c3\u200A')
  })

  // A rem is 14 on native, where `size-2` is 7 px and the dot in flight would differ from it.
  it('draws the outcome dot 8 px across, in a box of its size', () => {
    render(<RunRow run={RUN} selected={false} read={null} />)

    const sizes: string[] = []
    let node: HTMLElement | null = screen.getByRole('img', { name: 'completed' })
    for (; node !== null; node = node.parentElement) {
      sizes.push(...Array.from(node.classList).filter((name) => name.startsWith('size-')))
    }
    expect(sizes).toEqual(['size-[8px]', 'size-[8px]'])
  })

  // Android keeps a label its view once had, and React would keep the view.
  it("draws a run's reason on another view than the entry's, which had a label", () => {
    const live: TurnCapture = {
      ...RUN,
      endedAt: undefined,
      outcome: undefined,
      anchorEntryId: 'entry_71',
      targetEntryId: 'entry_71',
    }
    const { rerender } = render(<RunRow run={live} selected={false} read={null} />)
    const entry = screen.getByText(/^→ /)

    const failed: TurnCapture = {
      ...live,
      endedAt: 1000,
      outcome: 'failed',
      outcomeReason: 'HTTP 500',
    }
    rerender(<RunRow run={failed} selected={false} read={null} />)
    expect(screen.getByText('HTTP 500')).not.toBe(entry)
  })

  it('gives a header another press once a press selects its turn instead of opening it', () => {
    const header = (
      <TurnRow
        turn={{ key: 'run:act_1', branchId: 'br_main', anchorEntryId: null, runs: [RUN] }}
        expanded
        selected={false}
        read={null}
      />
    )
    const { rerender } = render(header)
    const toggle = screen.getByTestId('press')

    tier.current = 'tablet'
    rerender(cloneElement(header))
    expect(screen.getByTestId('press')).not.toBe(toggle)
  })
})
