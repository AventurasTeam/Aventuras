// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import type { ReactNode } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { DetailsDisclosure } from './entry-card-system'

// This project resolves react-native to RN Web, so the native branch needs its platform pinned.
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
  }
})
// Stubbed: each ships JSX or native code the unit bundler can't load, and none is under test.
vi.mock('lucide-react-native', () => ({ ChevronDown: null, ChevronRight: null, Copy: null }))
vi.mock('@/components/ui/icon', () => ({ Icon: () => null }))
vi.mock('@/components/ui/icon-action', () => ({ IconAction: () => null }))
vi.mock('@/components/ui/text', () => ({
  Text: ({ children }: { children: ReactNode }) => children,
}))

afterEach(cleanup)

describe("a native DetailsDisclosure's reveal", () => {
  it('opens without scrolling a host that is an HTMLElement but has no scrollIntoView', () => {
    // jsdom's elements stand in for React Native's: instances of the global HTMLElement, which
    // React Native polyfills on native, with no scrollIntoView.
    expect(HTMLElement.prototype.scrollIntoView).toBeUndefined()
    render(<DetailsDisclosure detail="HTTP 500" tier="phone" />)

    fireEvent.click(screen.getByRole('button'))

    expect(screen.getByText('HTTP 500')).toBeTruthy()
  })
})
