// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'

import type { Section } from '@/components/ui/searchable-overlay-list'

import { CalendarPicker, type CalendarOption } from './calendar-picker'

// Stubbed: the list ships native code the unit bundler can't load. What the picker hands it for a
// typed search is under test.
vi.mock('@/components/ui/searchable-overlay-list', () => ({
  SearchableOverlayList: ({
    sections,
    onQueryChange,
  }: {
    sections: Section<CalendarOption>[]
    onQueryChange: (query: string) => void
  }) => (
    <>
      <input aria-label="search" onChange={(event) => onQueryChange(event.target.value)} />
      {sections
        .flatMap((section) => section.rows)
        .map((row) => (
          <span key={row.id} data-testid="row">
            {row.id}
          </span>
        ))}
    </>
  ),
}))
vi.mock('@/hooks/use-tier', () => ({ useTier: () => 'desktop' }))
vi.mock('@/lib/keyboard', () => ({ webEnterProps: () => undefined }))
vi.mock('@/components/ui/chip', () => ({ Chip: () => null }))
vi.mock('@/components/ui/text', () => ({ Text: () => null }))

afterEach(cleanup)

const OPTIONS: CalendarOption[] = [
  { id: 'cal_name', name: 'ΟΔΟΣΕΙΟ', type: 'custom', tierPath: 'year' },
  { id: 'cal_tier', name: 'Harbour', type: 'custom', tierPath: 'ΟΔΟΣΕΙΟ → day' },
  { id: 'cal_name_end', name: 'ΟΔΟΣ', type: 'custom', tierPath: 'year' },
  { id: 'cal_tier_end', name: 'Quay', type: 'custom', tierPath: 'ΟΔΟΣ → day' },
  { id: 'cal_hall', name: 'Hall', type: 'custom', tierPath: 'count' },
]

// Lower-casing gives a search's last sigma its word-final form, which the name's inner one isn't.
it('finds a part of a name or a tier path that ends in a capital sigma', () => {
  render(
    <CalendarPicker
      options={OPTIONS}
      selectedId="cal_hall"
      summary={{ tiers: [], subdivisions: 'none', eras: 'none', sampleRender: 'day 1' }}
      onSelect={() => {}}
      onManageInVault={() => {}}
      onEditInVault={() => {}}
    />,
  )

  fireEvent.change(screen.getByRole('textbox', { name: 'search' }), { target: { value: 'ΟΔΟΣ' } })

  expect(screen.getAllByTestId('row').map((row) => row.textContent)).toEqual([
    'cal_name',
    'cal_tier',
    'cal_name_end',
    'cal_tier_end',
  ])
})
