// @vitest-environment jsdom
import { cleanup, render, screen, within } from '@testing-library/react'
import type { ReactNode } from 'react'
import type { ScrollViewProps } from 'react-native'
import { afterEach, describe, expect, it, vi } from 'vitest'

import type { ScrollComponent } from '@/components/ui/scroll-component'

import { JSONViewer } from './json-viewer'

vi.mock('@/hooks/use-tier', () => ({ useTier: () => 'phone' }))
// Stubbed: each ships JSX or native code the unit bundler can't load, and none is under test.
vi.mock('lucide-react-native', () => ({ X: null }))
vi.mock('@/components/ui/button', () => ({
  Button: ({ children }: { children: ReactNode }) => children,
}))
vi.mock('@/components/ui/icon-action', () => ({ IconAction: () => null }))
vi.mock('@/components/ui/json-block', () => ({
  JSONBlock: ({ data }: { data: unknown }) => JSON.stringify(data),
}))
vi.mock('@/components/ui/text', () => ({
  Text: ({ children }: { children: ReactNode }) => <span>{children}</span>,
}))
// A fixed-detent Sheet's content swaps the scroll container, as the native one does for gorhom's.
vi.mock('@/components/ui/sheet', async () => {
  const { ScrollComponentContext } = await import('@/components/ui/scroll-component')
  const { StyleSheet } = await import('react-native')
  const SheetScroll = ({ children, style, keyboardShouldPersistTaps }: ScrollViewProps) => (
    <div
      data-testid="sheet-scroll"
      data-flex={StyleSheet.flatten(style)?.flex}
      data-persist-taps={keyboardShouldPersistTaps}
    >
      {children}
    </div>
  )
  return {
    Sheet: ({ children }: { children: ReactNode }) => children,
    SheetContent: ({ children }: { children: ReactNode }) => (
      <ScrollComponentContext.Provider value={SheetScroll as ScrollComponent}>
        {children}
      </ScrollComponentContext.Provider>
    ),
  }
})

afterEach(cleanup)

describe("the viewer's body in a phone Sheet", () => {
  it("scrolls in the Sheet's own container, which fills what the header leaves", () => {
    render(<JSONViewer open onOpenChange={() => {}} title="Call" data={{ alpha: 1 }} />)

    const scroll = screen.getByTestId('sheet-scroll')
    expect(within(scroll).getByText('{"alpha":1}')).toBeTruthy()
    expect(within(scroll).queryByText('Call')).toBeNull()
    // gorhom's scroll view takes no className, so the size has to come as a style.
    expect(scroll.dataset.flex).toBe('1')
    expect(scroll.dataset.persistTaps).toBe('handled')
  })
})
