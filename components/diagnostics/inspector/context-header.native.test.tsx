// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react'
import type { ReactNode } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import type { TurnCapture } from '@/lib/diagnostics'
import type { TurnBoundary } from '@/lib/history'

import { ContextHeader } from './context-header'
import type { Turn, TurnsScope } from './group-turns'
import type { BoundariesRead } from './use-turn-boundaries'

// Platform reports Android, so each field's slack is the hair space. Text renders as a span, so
// each field's text is one node, and the View is a plain div.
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
// Stands in for the Tag, which adds the slack to its own label: the header passes a bare one.
vi.mock('@/components/ui/tag', () => ({
  Tag: ({ children }: { children: ReactNode }) => <span>{children}</span>,
}))

// Local time, since the clock reads local time.
const START = new Date(2026, 11, 23, 14, 2, 17).getTime()
const ENTRY = 'entry_47'
const ROW: TurnBoundary = {
  entryId: ENTRY,
  position: 47,
  kind: 'ai_reply',
  createPosition: 12,
  createActionId: 'act_reply_47',
}
const READ: BoundariesRead = {
  issuedAt: START + 60_000,
  rows: [ROW],
  byId: new Map([[ENTRY, ROW]]),
}

const CLOSE: TurnCapture = {
  actionId: 'act_c4d50e77-91aa-4b0c-b2f3-0e1d2c3b4a59',
  kind: 'chapter-close',
  branchId: 'br_main',
  startedAt: START,
  endedAt: START + 2100,
  outcome: 'failed',
  outcomeReason: 'The metadata call failed',
  phaseEvents: [],
  summary: { kind: 'chapter-close', chapterId: 'ch_3', sequenceNumber: 3 },
}
const REPLY: TurnCapture = {
  actionId: 'act_3f9a2c11-5b7e-4c2d-9a8e-1f2b3c4d5e6f',
  kind: 'per-turn',
  branchId: 'br_main',
  startedAt: START,
  endedAt: START + 2100,
  outcome: 'completed',
  phaseEvents: [],
  anchorEntryId: ENTRY,
  targetEntryId: ENTRY,
}

const turnOf = (run: TurnCapture): Turn => ({
  key: `br_main:${ENTRY}`,
  branchId: 'br_main',
  anchorEntryId: ENTRY,
  runs: [run],
})

afterEach(cleanup)

/** The text of every span in order: each field's `Text` with its slack, and the dots between. */
const spanTexts = (container: HTMLElement) =>
  Array.from(container.querySelectorAll('span'), (span) => span.textContent)

describe('the context header on native', () => {
  // Android can wrap the last letter of a text sized to its content out of view.
  it('gives each field of a run a hair of slack', () => {
    const scope: TurnsScope = { kind: 'run', turn: turnOf(CLOSE), run: CLOSE }
    const { container } = render(<ContextHeader scope={scope} read={null} />)

    expect(spanTexts(container)).toEqual([
      'chapter close\u200A',
      '·',
      'c4d50e\u200A',
      '·',
      'failed',
      '·',
      'ch. 3\u200A',
      '·',
      '23 Dec 14:02:17\u200A',
      '·',
      '2.10s\u200A',
    ])
  })

  it("gives a per-turn run's entry target a hair of slack", () => {
    const scope: TurnsScope = { kind: 'run', turn: turnOf(REPLY), run: REPLY }
    const { container } = render(<ContextHeader scope={scope} read={READ} />)

    expect(spanTexts(container)).toEqual([
      'per-turn\u200A',
      '·',
      '3f9a2c\u200A',
      '·',
      'completed',
      '·',
      '→ entry #47\u200A',
      '·',
      '23 Dec 14:02:17\u200A',
      '·',
      '2.10s\u200A',
    ])
  })

  it('gives each field of a turn a hair of slack', () => {
    const scope: TurnsScope = { kind: 'turn', turn: turnOf(REPLY) }
    const { container } = render(<ContextHeader scope={scope} read={READ} />)

    expect(spanTexts(container)).toEqual([
      'entry #47\u200A',
      '·',
      '23 Dec 14:02:17\u200A',
      '·',
      '1 run\u200A',
    ])
  })

  // Android keeps a label its view once had, and React would keep the view.
  it("draws a chapter on another view than the last run's entry, which had a label", () => {
    const onReply: TurnsScope = { kind: 'run', turn: turnOf(REPLY), run: REPLY }
    const { rerender } = render(<ContextHeader scope={onReply} read={READ} />)
    const entry = screen.getByText(/^→ entry #47/)

    const onClose: TurnsScope = { kind: 'run', turn: turnOf(CLOSE), run: CLOSE }
    rerender(<ContextHeader scope={onClose} read={READ} />)
    expect(screen.getByText(/^ch\. 3/)).not.toBe(entry)
  })
})
