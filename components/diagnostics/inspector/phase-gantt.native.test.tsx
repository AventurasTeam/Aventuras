// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react'
import type { ReactNode } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import type { TurnCapture } from '@/lib/diagnostics'

import { PhaseGanttView } from './phase-gantt'

// What Android gets and a story can't see.
vi.mock('react-native', async (importOriginal) => {
  const rn = await importOriginal<{ Platform: object }>()
  const Box = ({ children }: { children?: ReactNode }) => <div>{children}</div>
  return {
    ...rn,
    Platform: { ...rn.Platform, OS: 'android' },
    ScrollView: Box,
    View: (props: {
      children?: ReactNode
      role?: string
      accessible?: boolean
      accessibilityLabel?: string
      className?: string
    }) => (
      <div
        role={props.role}
        aria-label={props.accessibilityLabel}
        data-accessible={props.accessible}
        className={props.className}
      >
        {props.children}
      </div>
    ),
  }
})
// Stubbed: these reach modules the unit bundler can't load.
vi.mock('@/components/ui/text', async () => {
  const { createContext } = await import('react')
  return {
    Text: ({ children }: { children: ReactNode }) => <span>{children}</span>,
    TextClassContext: createContext<string | undefined>(undefined),
  }
})
vi.mock('@/hooks/use-is-route-focused', () => ({ useIsRouteFocused: () => true }))
vi.mock('../pulse-dot', () => ({ PulseDot: () => null }))

const RUN: TurnCapture = {
  actionId: 'act_1',
  kind: 'per-turn',
  branchId: 'br_main',
  startedAt: 0,
  endedAt: 1000,
  outcome: 'completed',
  phaseEvents: [{ phase: 'narrative', kind: 'enter', at: 0 }],
}

afterEach(cleanup)

describe('the gantt on native', () => {
  // A bar stands alone, so it has to be the stop that speaks its label.
  it('makes each bar a stop of its own', () => {
    render(<PhaseGanttView runs={[RUN]} grouped={false} now={1000} />)

    const bar = screen.getByRole('img', { name: 'narrative, 1.00s' })
    expect(bar.dataset.accessible).toBe('true')
  })

  // In px: a rem is 14 on native, and neither the bar's least width nor the dot is in rem.
  it('keeps a bar of the least width, and the dot half past its end, inside the track', () => {
    const live: TurnCapture = { ...RUN, endedAt: undefined, outcome: undefined }
    render(<PhaseGanttView runs={[live]} grouped={false} now={1000} />)

    const bar = screen.getByRole('img', { name: 'narrative, 1.00s, running' })
    expect(bar.parentElement?.parentElement?.classList).toContain('pr-[8px]')
    expect(bar.firstElementChild?.classList).toContain('-right-[4px]')
  })

  // Android can wrap the last letter of a text sized to its content out of view.
  it('gives the axis labels a hair of slack', () => {
    render(<PhaseGanttView runs={[RUN]} grouped={false} now={1000} />)

    const labels = ['0.00s', '0.50s'].map((label) => screen.getByText(label).textContent)
    expect(labels).toEqual(['0.00s\u200A', '0.50s\u200A'])
  })

  it('gives a duration label a hair of slack', () => {
    const run: TurnCapture = {
      ...RUN,
      phaseEvents: [{ phase: 'narrative', kind: 'enter', at: 200 }],
    }
    render(<PhaseGanttView runs={[run]} grouped={false} now={1000} />)

    expect(screen.getByText('0.80s').textContent).toBe('0.80s\u200A')
  })
})
