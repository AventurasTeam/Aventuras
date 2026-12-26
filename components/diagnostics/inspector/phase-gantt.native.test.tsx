// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react'
import type { ReactNode } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import type { TurnCapture } from '@/lib/diagnostics'

import { PhaseGanttView } from './phase-gantt'

// What Android gets and a story can't see: RN Web drops the prop before the DOM.
vi.mock('react-native', async (importOriginal) => {
  const rn = await importOriginal<object>()
  const Box = ({ children }: { children?: ReactNode }) => <div>{children}</div>
  return {
    ...rn,
    ScrollView: Box,
    View: (props: {
      children?: ReactNode
      role?: string
      accessible?: boolean
      accessibilityLabel?: string
    }) => (
      <div
        role={props.role}
        aria-label={props.accessibilityLabel}
        data-accessible={props.accessible}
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
})
