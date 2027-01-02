// @vitest-environment jsdom
import { act, cleanup, render, screen } from '@testing-library/react'
import { useLayoutEffect, useState, type ReactNode } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { __addTestUiLanguage, __resetUiLanguages, applyUiLanguage } from '@/lib/i18n'

import { Autocomplete } from './autocomplete'
import {
  SearchableOverlayList,
  type Section,
  type SearchableOverlayListProps,
} from './searchable-overlay-list'

type FieldProps = { value: string; onChangeText: (text: string) => void }
const device = vi.hoisted(() => ({
  tier: 'phone',
  type: (_text: string): void => {},
  mountedWith: '',
  list: null as { className?: string; style?: unknown } | null,
  panelStyle: null as unknown,
}))
vi.mock('@/hooks/use-tier', () => ({ useTier: () => device.tier }))
// This project resolves react-native to RN Web, so the native branch needs its platform pinned.
vi.mock('react-native', async (importOriginal) => {
  const rn = await importOriginal<{ Platform: object }>()
  return {
    ...rn,
    TextInput: function FakeTextInput({ value, onChangeText }: FieldProps) {
      const [mountedWith] = useState(value)
      device.mountedWith = mountedWith
      device.type = onChangeText
      return null
    },
    Platform: {
      ...rn.Platform,
      OS: 'android',
      select: (spec: Record<string, unknown>) =>
        'android' in spec ? spec.android : 'native' in spec ? spec.native : spec.default,
    },
  }
})
// Stubbed: each ships native code, JSX or Flow the unit bundler can't load, and none of their
// output is under test.
vi.mock('@gorhom/bottom-sheet', () => ({
  BottomSheetSectionList: null,
  SCROLLABLE_STATUS: {},
  useBottomSheetInternal: () => ({}),
}))
vi.mock('@rn-primitives/popover', () => ({}))
vi.mock('@rn-primitives/portal', () => ({ Portal: null }))
vi.mock('@rn-primitives/slot', () => ({ Slot: null }))
vi.mock('lucide-react-native', () => ({ Check: null, Search: null, X: null }))
vi.mock('react-native-gesture-handler', () => ({
  ScrollView: ({ children, className, style }: Record<string, unknown>) => {
    device.list = { className: className as string | undefined, style }
    return children
  },
}))
vi.mock('react-native-reanimated', () => ({ useAnimatedReaction: () => {} }))
vi.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: null }))
vi.mock('react-native-screens', () => ({ FullWindowOverlay: null }))
vi.mock('@/components/ui/icon', () => ({ Icon: () => null }))
vi.mock('@/components/ui/dialog', () => ({
  Dialog: ({ open, children }: { open: boolean; children: ReactNode }) => (open ? children : null),
  DialogContent: ({ children, style }: { children: ReactNode; style?: unknown }) => {
    device.panelStyle = style
    return children
  },
  DialogTitle: () => null,
}))
vi.mock('@/components/ui/sheet', () => ({ Sheet: () => null, SheetContent: () => null }))

beforeEach(() => {
  __addTestUiLanguage('de', { common: { searchableList: { openPicker: 'Auswahl öffnen' } } })
  applyUiLanguage('de')
})

afterEach(() => {
  cleanup()
  __resetUiLanguages()
  device.tier = 'phone'
  device.list = null
  device.panelStyle = null
})

describe("a native tablet's centered list", () => {
  function renderCentered() {
    device.tier = 'tablet'
    render(
      <SearchableOverlayList<string>
        searchPlacement="in-overlay"
        centered
        open
        onOpenChange={() => {}}
        ariaLabel="Lead"
        sections={[{ id: 'all', rows: [{ id: 'a', data: 'A' }] }]}
        onQueryChange={() => {}}
        renderRow={() => null}
        onActivate={() => {}}
      />,
    )
  }

  it('sizes by its rows and shrinks under the cap: a zero basis leaves it no height', () => {
    renderCentered()
    expect(device.list).toEqual({ className: '', style: { flexGrow: 1, flexShrink: 1 } })
  })

  it('caps its panel by a share of the frame, which the soft keyboard shrinks', () => {
    renderCentered()
    expect(device.panelStyle).toEqual({ maxHeight: '90%' })
  })
})

describe('the props of a centered list', () => {
  it('ask for a name and a controlled open, and take no trigger, at the type level', () => {
    type Props = SearchableOverlayListProps<string>
    const base = {
      sections: [] as Section<string>[],
      onQueryChange: () => {},
      renderRow: () => null,
      onActivate: () => {},
    }
    const named = { ...base, ariaLabel: 'Lead', onOpenChange: () => {} }
    const whole = { ...named, centered: true, open: false, searchPlacement: 'in-overlay' } as const
    const accepted: Props = whole

    // @ts-expect-error a centered list is named by `ariaLabel`.
    const unnamed: Props = { ...whole, ariaLabel: undefined }
    // @ts-expect-error it has no trigger to draw.
    const triggered: Props = { ...whole, renderTrigger: () => null }
    // @ts-expect-error it opens by `open` alone.
    const uncontrolled: Props = { ...whole, open: undefined }
    // @ts-expect-error and reports its closing.
    const silent: Props = { ...whole, onOpenChange: undefined }
    // @ts-expect-error its search field is inside it.
    const inline: Props = { ...whole, searchPlacement: 'as-trigger' }

    const all = [accepted, unnamed, triggered, uncontrolled, silent, inline]
    expect(all.map((props) => props.centered)).toEqual([true, true, true, true, true, true])
  })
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

describe("a native tablet's text field over its suggestions", () => {
  it('mounts with the text its host holds', () => {
    device.tier = 'tablet'
    render(<Autocomplete label="Category" value="cosmology" onValueChange={() => {}} />)
    expect(device.mountedWith).toBe('cosmology')
  })

  it('keeps a key that lands once the last one is drawn, before that render’s effects', () => {
    device.tier = 'tablet'
    const held = { text: '' }
    function Host() {
      const [text, setText] = useState('')
      useLayoutEffect(() => {
        held.text = text
        if (text === 'a') device.type('ab')
      }, [text])
      return <Autocomplete label="Category" value={text} onValueChange={setText} />
    }
    render(<Host />)

    act(() => device.type('a'))

    expect(held.text).toBe('ab')
  })
})
