// @vitest-environment jsdom
import { cleanup, render, screen, within } from '@testing-library/react'
import type { ReactNode } from 'react'
import type { ScrollViewProps } from 'react-native'
import { afterEach, describe, expect, it, vi } from 'vitest'

import type { ScrollComponent } from '@/components/ui/scroll-component'

import { JSONViewer } from './json-viewer'

// This project resolves react-native to RN Web, so the native branch needs its platform pinned.
vi.mock('react-native', async (importOriginal) => {
  const rn = await importOriginal<{ Platform: object }>()
  return { ...rn, Platform: { ...rn.Platform, OS: 'android' } }
})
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
    // A class on gorhom's scroll view can't be relied on, so the size has to come as a style.
    expect(scroll.dataset.flex).toBe('1')
    expect(scroll.dataset.persistTaps).toBe('handled')
  })
})

describe("the viewer's title on Android", () => {
  // Android has no `<wbr>`: a zero-width space is the one break it takes inside a word.
  it('may break after each separator of a kind or a host', () => {
    render(<JSONViewer open onOpenChange={() => {}} title="Log · app.a_b · 10:42" data={1} />)

    expect(screen.getByText(/^Log/).textContent).toBe('Log · app.\u200Ba_\u200Bb · 10:42')
  })
})
