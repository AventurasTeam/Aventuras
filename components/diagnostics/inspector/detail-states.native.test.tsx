// @vitest-environment jsdom
import { cleanup, render } from '@testing-library/react'
import type { ReactNode } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { EditUnplaced, NoSelection, RunAgedOut } from './detail-states'
import { storyDelta } from '../stories/delta-fixtures'

// Platform reports Android, so each piece of copy and each button label gets the hair space.
// Text and Button render as span and button, so each label is one node and the View is a div.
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
vi.mock('@/components/ui/button', () => ({
  Button: ({ children }: { children: ReactNode }) => <button>{children}</button>,
}))
vi.mock('@/hooks/use-tier', () => ({ useTier: () => 'desktop' }))
vi.mock('./press-turns', () => ({ leaveDeadEnd: () => {} }))

afterEach(cleanup)

/** The text of every span in document order, slack included. */
const spanTexts = (container: HTMLElement) =>
  Array.from(container.querySelectorAll('span'), (span) => span.textContent)

describe('the pane states on native', () => {
  // Android can wrap the last letter of a text sized to its content out of view.
  it('gives the no-selection line and its aged-out note a hair of slack', () => {
    const { container } = render(<NoSelection agedOut />)

    expect(spanTexts(container)).toEqual([
      'Select a turn or run from the list to inspect.\u200A',
      'Selected turn aged out.\u200A',
    ])
  })

  it("gives the aged-out arrival's title, body and buttons a hair of slack", () => {
    const { container } = render(<RunAgedOut actionId="act_3f9a2c11-5b7e-4c2d-9a8e-1f2b3c4d5e6f" />)

    expect(spanTexts(container)).toEqual([
      'Turn 3f9a2c aged out — its in-memory diagnostic capture is no longer in the buffer.\u200A',
      'Cross-cut HTTP calls, log entries, and deltas for this actionId may still exist. Open the source tab to inspect them.\u200A',
      'Open Call log\u200A',
      'Open Logs\u200A',
      'Open Delta log\u200A',
    ])
  })

  it("gives the unplaced edit's title and button a hair of slack", () => {
    const { container } = render(<EditUnplaced delta={storyDelta()} />)

    expect(spanTexts(container)).toEqual([
      "This edit's turn has no capture in the buffer\u200A",
      'Open Delta log\u200A',
    ])
  })
})
