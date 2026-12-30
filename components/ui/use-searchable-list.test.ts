// @vitest-environment jsdom
import { act, renderHook } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'

import type { Section } from './searchable-overlay-list'
import { useSearchableList } from './use-searchable-list'

type Data = { label: string }

function sectionsOf(groups: string[][], disabled: readonly string[] = []): Section<Data>[] {
  return groups.map((ids, index) => ({
    id: `group-${index}`,
    rows: ids.map((id) => ({ id, disabled: disabled.includes(id), data: { label: id } })),
  }))
}

function renderList(initial: Section<Data>[]) {
  return renderHook(
    ({ sections }) =>
      useSearchableList<Data>({ sections, onQueryChange: vi.fn(), searchPlacement: 'in-overlay' }),
    { initialProps: { sections: initial } },
  )
}

// searchable-overlay-list.md → In-flight gating.
describe('useSearchableList — a highlighted row gone disabled', () => {
  const groups = [
    ['a', 'b', 'c'],
    ['d', 'e'],
  ]

  it('hands the highlight to the nearest enabled row, the following one on a tie', () => {
    const { result, rerender } = renderList(sectionsOf(groups))
    act(() => result.current.setHighlightedId('b'))

    rerender({ sections: sectionsOf(groups, ['b']) })

    expect(result.current.highlightedId).toBe('c')
  })

  it('reaches back when nothing after it is enabled', () => {
    const { result, rerender } = renderList(sectionsOf(groups))
    act(() => result.current.setHighlightedId('d'))

    rerender({ sections: sectionsOf(groups, ['d', 'e']) })

    expect(result.current.highlightedId).toBe('c')
  })

  it('skips disabled neighbours and crosses section boundaries', () => {
    const { result, rerender } = renderList(sectionsOf(groups))
    act(() => result.current.setHighlightedId('c'))

    rerender({ sections: sectionsOf(groups, ['b', 'c', 'd']) })

    expect(result.current.highlightedId).toBe('e')
  })

  it('clears the highlight when no row stays enabled', () => {
    const { result, rerender } = renderList(sectionsOf(groups))
    act(() => result.current.setHighlightedId('b'))

    rerender({ sections: sectionsOf(groups, ['a', 'b', 'c', 'd', 'e']) })

    expect(result.current.highlightedId).toBeNull()
  })

  it('re-anchors on the first enabled row when the highlighted row leaves the list', () => {
    const { result, rerender } = renderList(sectionsOf(groups))
    act(() => result.current.setHighlightedId('d'))

    rerender({ sections: sectionsOf([['a', 'b', 'c'], ['e']]) })

    expect(result.current.highlightedId).toBe('a')
  })
})

describe('useSearchableList — a query seeded at the mount', () => {
  it('highlights its first row, as a typed one does', () => {
    const { result } = renderHook(() =>
      useSearchableList<Data>(
        {
          sections: sectionsOf([['cosmology', 'cosmos']]),
          onQueryChange: vi.fn(),
          searchPlacement: 'as-trigger',
        },
        'cosmo',
      ),
    )

    expect(result.current.highlightedId).toBe('cosmology')
  })
})
