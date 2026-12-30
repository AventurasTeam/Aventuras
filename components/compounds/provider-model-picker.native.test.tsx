// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import type { ReactNode } from 'react'
import type { ScrollViewProps } from 'react-native'
import { afterEach, describe, expect, it, vi } from 'vitest'

import type { ScrollComponent } from '@/components/ui/scroll-component'
import { t } from '@/lib/i18n'

import { ProviderModelPicker } from './provider-model-picker'

const keyboard = vi.hoisted(() => ({ dismiss: vi.fn(), shown: new Set<() => void>() }))
// This project resolves react-native to RN Web, so the native branch needs its platform pinned.
vi.mock('react-native', async (importOriginal) => {
  const rn = await importOriginal<{ Platform: object }>()
  return {
    ...rn,
    Platform: { ...rn.Platform, OS: 'android', select: () => undefined },
    Keyboard: {
      dismiss: keyboard.dismiss,
      addListener: (event: string, listener: () => void) => {
        if (event === 'keyboardDidShow') keyboard.shown.add(listener)
        return { remove: () => keyboard.shown.delete(listener) }
      },
    },
  }
})
// Stubbed: each ships JSX or native code the unit bundler can't load, and none is under test.
vi.mock('lucide-react-native', () => ({
  Brain: null,
  Check: null,
  ChevronDown: null,
  ChevronUp: null,
  Cog: null,
  RefreshCw: null,
  Star: null,
  TriangleAlert: null,
}))
vi.mock('@/components/ui/button', async () => {
  const { Pressable } = await import('react-native')
  return {
    Button: ({ children, onPress }: { children: ReactNode; onPress?: () => void }) => (
      <Pressable role="button" onPress={onPress}>
        {children}
      </Pressable>
    ),
  }
})
vi.mock('@/components/ui/icon', () => ({ Icon: () => null }))
vi.mock('@/components/ui/icon-action', () => ({ IconAction: () => null }))
vi.mock('@/components/ui/input', () => ({ Input: () => null }))
vi.mock('@/components/ui/tag', () => ({ Tag: () => null }))
vi.mock('@/components/ui/text', () => ({
  Text: ({ children }: { children: ReactNode }) => <span>{children}</span>,
}))
// The list's phone Sheet has a fixed detent: it swaps the scroll container, as the native one does
// for gorhom's, and draws the footer inside it.
vi.mock('@/components/ui/searchable-overlay-list', async () => {
  const { ScrollComponentContext } = await import('@/components/ui/scroll-component')
  const SheetScroll = ({ children, keyboardShouldPersistTaps }: ScrollViewProps) => (
    <div data-testid="sheet-scroll" data-persist-taps={keyboardShouldPersistTaps}>
      {children}
    </div>
  )
  return {
    SearchableOverlayList: ({ renderFooter }: { renderFooter: () => ReactNode }) => (
      <ScrollComponentContext.Provider value={SheetScroll as ScrollComponent}>
        {renderFooter()}
      </ScrollComponentContext.Provider>
    ),
  }
})

afterEach(() => {
  cleanup()
  vi.clearAllMocks()
})

const PROVIDERS = ['Anthropic', 'OpenRouter', 'Local'].map((name) => ({
  id: name.toLowerCase(),
  name,
  models: [],
  hasFetchedList: true,
}))

describe("the custom model's `Under:` list in a phone Sheet", () => {
  // The Sheet's own pan takes every drag over a plain ScrollView
  // (lessons-learned/plain-scrollview-in-sheet.md).
  it("scrolls in the Sheet's own container", () => {
    render(
      <ProviderModelPicker
        value={null}
        onChange={() => {}}
        providers={PROVIDERS}
        favorites={[]}
        onFavoriteToggle={() => {}}
        onAddCustom={() => {}}
      />,
    )

    fireEvent.click(screen.getByRole('button', { name: t('modelPicker.addCustomExpand') }))
    expect(screen.queryByRole('option')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Anthropic' }))

    const scroll = screen.getByTestId('sheet-scroll')
    expect(
      within(scroll)
        .getAllByRole('option')
        .map((option) => option.textContent),
    ).toEqual(['Anthropic', 'OpenRouter', 'Local'])
    expect(scroll.dataset.persistTaps).toBe('handled')
  })

  // A keyboard and the open list together leave the form's buttons and the models no room.
  it('never stands open beside the keyboard', () => {
    render(
      <ProviderModelPicker
        value={null}
        onChange={() => {}}
        providers={PROVIDERS}
        favorites={[]}
        onFavoriteToggle={() => {}}
        onAddCustom={() => {}}
      />,
    )
    fireEvent.click(screen.getByRole('button', { name: t('modelPicker.addCustomExpand') }))
    const under = screen.getByRole('button', { name: 'Anthropic' })

    fireEvent.click(under)
    expect(keyboard.dismiss).toHaveBeenCalledOnce()
    fireEvent.click(under)
    expect(keyboard.dismiss).toHaveBeenCalledOnce()

    fireEvent.click(under)
    act(() => keyboard.shown.forEach((shown) => shown()))
    expect(screen.queryByRole('option')).toBeNull()
  })
})
