// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react'
import type { ReactNode } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import type { TurnCapture } from '@/lib/diagnostics'

import { ContextHeader } from './context-header'
import type { Turn, TurnsScope } from './group-turns'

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
    View: ({ children }: { children?: ReactNode }) => <div>{children}</div>,
  }
})
vi.mock('@/components/ui/text', async () => {
  const { createContext } = await import('react')
  return {
    Text: ({ children }: { children: ReactNode }) => <span>{children}</span>,
    TextClassContext: createContext<string | undefined>(undefined),
  }
})
// The Tag's own slack is its concern; this asserts the header's fields alone.
vi.mock('@/components/ui/tag', () => ({
  Tag: ({ children }: { children: ReactNode }) => <span>{children}</span>,
}))

const RUN: TurnCapture = {
  actionId: 'act_c4d50e77-91aa-4b0c-b2f3-0e1d2c3b4a59',
  kind: 'chapter-close',
  branchId: 'br_main',
  startedAt: 0,
  endedAt: 2100,
  outcome: 'failed',
  outcomeReason: 'The metadata call failed',
  phaseEvents: [],
  summary: { kind: 'chapter-close', chapterId: 'ch_3', sequenceNumber: 3 },
}
const TURN: Turn = { key: 'run:act_1', branchId: 'br_main', anchorEntryId: null, runs: [RUN] }

afterEach(cleanup)

describe('the context header on native', () => {
  // Android can wrap the last letter of a text sized to its content out of view.
  it("gives a run's content-sized fields a hair of slack", () => {
    const scope: TurnsScope = { kind: 'run', turn: TURN, run: RUN }
    render(<ContextHeader scope={scope} read={null} />)

    expect(screen.getByText(/^chapter close/).textContent).toBe('chapter close\u200A')
    expect(screen.getByText(/^c4d50e/).textContent).toBe('c4d50e\u200A')
    expect(screen.getByText(/^ch\. 3/).textContent).toBe('ch. 3\u200A')
  })

  it("gives a turn's content-sized fields a hair of slack", () => {
    const scope: TurnsScope = { kind: 'turn', turn: TURN }
    render(<ContextHeader scope={scope} read={null} />)

    expect(screen.getByText(/^no entry/).textContent).toBe('no entry\u200A')
    expect(screen.getByText(/^1 run/).textContent).toBe('1 run\u200A')
  })
})
