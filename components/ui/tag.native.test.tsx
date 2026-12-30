// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react'
import type { ReactNode } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { Tag } from './tag'

// This project resolves react-native to RN Web, so the native branch needs its platform pinned.
vi.mock('react-native', async (importOriginal) => {
  const rn = await importOriginal<{ Platform: object }>()
  return { ...rn, Platform: { ...rn.Platform, OS: 'android', select: () => undefined } }
})
// Stubbed: each ships JSX the unit bundler can't load.
vi.mock('lucide-react-native', () => ({ X: null }))
vi.mock('@/components/ui/icon', () => ({ Icon: () => null }))
vi.mock('@/components/ui/text', async () => {
  const { createContext } = await import('react')
  return {
    Text: ({ children }: { children: ReactNode }) => <span data-testid="label">{children}</span>,
    TextClassContext: createContext<string | undefined>(undefined),
  }
})

afterEach(cleanup)

// Without it Android can wrap the last word out of the pill
// (lessons-learned/android-text-subpixel-wrap.md).
describe("a Tag's label on Android", () => {
  it('ends in a hair space when it is a string', () => {
    render(<Tag>the courier</Tag>)

    expect(screen.getByTestId('label').textContent).toBe('the courier\u200A')
  })

  it('is left alone when it is an element, which carries its own', () => {
    render(
      <Tag>
        <b data-testid="own">the courier</b>
      </Tag>,
    )

    expect(screen.getByTestId('own').parentElement?.textContent).toBe('the courier')
  })
})
