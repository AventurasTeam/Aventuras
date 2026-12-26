// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react'
import type { ReactNode } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { NoSelection, RunAgedOut } from './detail-states'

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
vi.mock('@/components/ui/button', () => ({
  Button: ({ children }: { children: ReactNode }) => <button>{children}</button>,
}))
vi.mock('@/hooks/use-tier', () => ({ useTier: () => 'desktop' }))
vi.mock('./press-turns', () => ({ leaveDeadEnd: () => {} }))

afterEach(cleanup)

// Testing Library trims whitespace before it matches, and the hair space is whitespace.
const rawText = (text: string) => (_: string, element: Element | null) =>
  element?.tagName === 'SPAN' && element.textContent === text

describe('the pane states on native', () => {
  // Android can wrap the last letter of a text sized to its content out of view.
  it('gives the no-selection copy a hair of slack, the aged-out note too', () => {
    render(<NoSelection agedOut />)

    expect(screen.getByText(rawText('Selected turn aged out.\u200A'))).toBeTruthy()
    expect(
      screen.getByText(rawText('Select a turn or run from the list to inspect.\u200A')),
    ).toBeTruthy()
  })

  // The note is a subtext of the line's empty state, so it follows the line in the tree.
  it('puts the aged-out note after the no-selection line', () => {
    render(<NoSelection agedOut />)

    const note = screen.getByText(rawText('Selected turn aged out.\u200A'))
    const line = screen.getByText(rawText('Select a turn or run from the list to inspect.\u200A'))
    expect(line.compareDocumentPosition(note) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })

  it("gives the aged-out arrival's copy and buttons a hair of slack", () => {
    render(<RunAgedOut actionId="act_3f9a2c11-5b7e-4c2d-9a8e-1f2b3c4d5e6f" />)

    expect(
      screen.getByText(
        rawText(
          'Turn 3f9a2c aged out — its in-memory diagnostic capture is no longer in the buffer.\u200A',
        ),
      ),
    ).toBeTruthy()
    expect(screen.getByText(rawText('Open Call log\u200A'))).toBeTruthy()
    expect(screen.getByText(rawText('Open Logs\u200A'))).toBeTruthy()
    expect(screen.getByText(rawText('Open Delta log\u200A'))).toBeTruthy()
  })
})
