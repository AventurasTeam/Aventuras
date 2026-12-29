// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'

import type { Section } from '@/components/ui/searchable-overlay-list'

import { ProviderModelPicker } from './provider-model-picker'

// Stubbed: each ships JSX or native code the unit bundler can't load. What the picker hands the
// list for a typed search is under test.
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
vi.mock('@/components/ui/searchable-overlay-list', () => ({
  SearchableOverlayList: ({
    sections,
    onQueryChange,
  }: {
    sections: Section<unknown>[]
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
vi.mock('@/components/ui/button', () => ({ Button: () => null }))
vi.mock('@/components/ui/icon', () => ({ Icon: () => null }))
vi.mock('@/components/ui/icon-action', () => ({ IconAction: () => null }))
vi.mock('@/components/ui/input', () => ({ Input: () => null }))
vi.mock('@/components/ui/tag', () => ({ Tag: () => null }))
vi.mock('@/components/ui/text', () => ({ Text: () => null }))

afterEach(cleanup)

const PROVIDERS = [
  { id: 'gate', name: 'ΟΔΟΣΕΙΟ', models: [{ id: 'm1' }], hasFetchedList: true },
  { id: 'gate-end', name: 'ΟΔΟΣ', models: [{ id: 'm3' }], hasFetchedList: true },
  { id: 'hall', name: 'Hall', models: [{ id: 'm2' }], hasFetchedList: true },
]

// Lower-casing gives a search's last sigma its word-final form, which the name's inner one isn't.
it("finds a part of a provider's name that ends in a capital sigma, favorites included", () => {
  render(
    <ProviderModelPicker
      value={null}
      onChange={() => {}}
      providers={PROVIDERS}
      favorites={[
        { providerId: 'gate', modelId: 'm1' },
        { providerId: 'hall', modelId: 'm2' },
      ]}
      onFavoriteToggle={() => {}}
      onAddCustom={() => {}}
    />,
  )

  fireEvent.change(screen.getByRole('textbox', { name: 'search' }), { target: { value: 'ΟΔΟΣ' } })

  const found = screen.getAllByTestId('row').map((row) => row.textContent)
  // The favorite, then each gate's own section.
  expect(found).toHaveLength(3)
  expect(found.every((id) => id?.includes('gate'))).toBe(true)
})
