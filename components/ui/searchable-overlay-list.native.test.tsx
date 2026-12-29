// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { __addTestUiLanguage, __resetUiLanguages, applyUiLanguage } from '@/lib/i18n'

import { SearchableOverlayList } from './searchable-overlay-list'

vi.mock('@/hooks/use-tier', () => ({ useTier: () => 'phone' }))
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
// Stubbed: each ships native code, JSX or Flow the unit bundler can't load, and the closed list
// renders only its trigger.
vi.mock('@gorhom/bottom-sheet', () => ({
  BottomSheetSectionList: null,
  SCROLLABLE_STATUS: {},
  useBottomSheetInternal: () => ({}),
}))
vi.mock('@rn-primitives/popover', () => ({}))
vi.mock('@rn-primitives/portal', () => ({ Portal: null }))
vi.mock('@rn-primitives/slot', () => ({ Slot: null }))
vi.mock('lucide-react-native', () => ({ Check: null, Search: null, X: null }))
vi.mock('react-native-gesture-handler', () => ({ ScrollView: null }))
vi.mock('react-native-reanimated', () => ({ useAnimatedReaction: () => {} }))
vi.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: null }))
vi.mock('react-native-screens', () => ({ FullWindowOverlay: null }))
vi.mock('@/components/ui/icon', () => ({ Icon: () => null }))
vi.mock('@/components/ui/sheet', () => ({ Sheet: () => null, SheetContent: () => null }))

beforeEach(() => {
  __addTestUiLanguage('de', { common: { searchableList: { openPicker: 'Auswahl öffnen' } } })
  applyUiLanguage('de')
})

afterEach(() => {
  cleanup()
  __resetUiLanguages()
})

describe("a native phone list's field-shaped trigger", () => {
  it('is named in the UI language when the caller gives no label', () => {
    render(
      <SearchableOverlayList<string>
        searchPlacement="as-trigger"
        sections={[]}
        onQueryChange={() => {}}
        renderRow={() => null}
        onActivate={() => {}}
      />,
    )

    expect(screen.getByRole('button', { name: 'Auswahl öffnen' })).toBeTruthy()
  })
})
