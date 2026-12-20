// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react'
import type { ReactNode } from 'react'
import { View } from 'react-native'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { Toolbar } from './toolbar'

vi.mock('@/hooks/use-tier', () => ({ useTier: () => 'desktop' }))
// Stubbed: each ships JSX, Flow or native code the unit bundler can't load, and no real slot
// renders here.
vi.mock('lucide-react-native', () => ({ Info: null, Search: null }))
vi.mock('@/components/ui/icon', () => ({ Icon: () => null }))
vi.mock('@rn-primitives/slot', () => ({ Slot: null }))
vi.mock('@/components/ui/select', () => ({ Select: () => null }))
vi.mock('@/components/ui/popover', () => ({
  Popover: () => null,
  PopoverContent: () => null,
  PopoverTrigger: () => null,
}))

afterEach(cleanup)

const order = () =>
  Array.from(document.querySelectorAll<HTMLElement>('[data-testid]')).map(
    (node) => node.dataset.testid,
  )

describe("Toolbar's slots", () => {
  it('places slots a Fast Refresh re-created, by the slot each carries', () => {
    function Other() {
      return <View testID="other" />
    }
    function RefreshedSearch() {
      return <View testID="search" />
    }
    RefreshedSearch.slot = Toolbar.Search.slot
    function RefreshedSort() {
      return <View testID="sort" />
    }
    RefreshedSort.slot = Toolbar.Sort.slot
    function RefreshedChips({ children }: { children?: ReactNode }) {
      return <View testID="chips-wrapper">{children}</View>
    }
    RefreshedChips.slot = Toolbar.FilterChips.slot

    render(
      <Toolbar narrow>
        <Other />
        <RefreshedSort />
        <RefreshedChips>
          <View testID="chip" />
        </RefreshedChips>
        <RefreshedSearch />
      </Toolbar>,
    )

    // Narrow: search first, the chips unwrapped into the row before sort, anything else last.
    expect(order()).toEqual(['search', 'chip', 'sort', 'other'])
    expect(screen.queryByTestId('chips-wrapper')).toBeNull()
  })
})
