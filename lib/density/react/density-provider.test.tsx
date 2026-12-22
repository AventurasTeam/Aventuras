// @vitest-environment jsdom
import { act, cleanup, render, renderHook } from '@testing-library/react'
import { useEffect } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { DensityProvider } from './density-provider'
import { useDensity } from './use-density'

const tier = vi.hoisted(() => ({ value: 'desktop' as 'phone' | 'tablet' | 'desktop' }))
vi.mock('@/hooks/use-tier', () => ({ useTier: () => tier.value }))

const mounted = vi.fn()
const seen = vi.fn()

function MountProbe() {
  useEffect(() => {
    mounted()
  }, [])
  return null
}

function ResolvedProbe() {
  seen(useDensity().resolved)
  return null
}

const density = () => document.body.getAttribute('data-density')

beforeEach(() => {
  tier.value = 'desktop'
  mounted.mockClear()
  seen.mockClear()
  document.body.removeAttribute('data-density')
})

afterEach(() => {
  cleanup()
})

describe('DensityProvider — web', () => {
  it('applies a given setting from the first commit', () => {
    tier.value = 'phone'
    render(
      <DensityProvider setting="compact">
        <ResolvedProbe />
      </DensityProvider>,
    )
    expect(density()).toBe('compact')
    expect(seen).toHaveBeenCalledWith('compact')
    expect(seen).not.toHaveBeenCalledWith('regular')
  })

  it('follows a changed setting without a remount', () => {
    tier.value = 'phone'
    const { rerender } = render(
      <DensityProvider setting="compact">
        <MountProbe />
      </DensityProvider>,
    )

    rerender(
      <DensityProvider setting="comfortable">
        <MountProbe />
      </DensityProvider>,
    )

    expect(density()).toBe('comfortable')
    expect(mounted).toHaveBeenCalledTimes(1)
  })

  it("re-resolves 'default' when the tier changes, without a remount", () => {
    const { rerender } = render(
      <DensityProvider setting="default">
        <MountProbe />
      </DensityProvider>,
    )
    expect(density()).toBe('compact')

    tier.value = 'tablet'
    rerender(
      <DensityProvider setting="default">
        <MountProbe />
      </DensityProvider>,
    )

    expect(density()).toBe('regular')
    expect(mounted).toHaveBeenCalledTimes(1)
  })

  it('holds an explicit setting across the same tier change', () => {
    const { rerender } = render(
      <DensityProvider setting="comfortable">
        <MountProbe />
      </DensityProvider>,
    )
    expect(density()).toBe('comfortable')

    tier.value = 'tablet'
    rerender(
      <DensityProvider setting="comfortable">
        <MountProbe />
      </DensityProvider>,
    )

    expect(density()).toBe('comfortable')
  })

  it('without a setting starts at default and follows setSetting', () => {
    const { result } = renderHook(() => useDensity(), { wrapper: DensityProvider })
    expect(result.current.setting).toBe('default')
    expect(density()).toBe('compact')

    act(() => result.current.setSetting('regular'))

    expect(result.current.setting).toBe('regular')
    expect(density()).toBe('regular')
  })
})

function NestedRoot({ root, nested }: { root: 'compact' | 'regular'; nested: boolean }) {
  return (
    <DensityProvider setting={root}>
      {nested ? <DensityProvider setting="comfortable">{null}</DensityProvider> : null}
    </DensityProvider>
  )
}

function ThreeLevelRoot({ inner }: { inner: boolean }) {
  return (
    <DensityProvider setting="compact">
      {inner ? (
        <DensityProvider setting="regular">
          <DensityProvider setting="comfortable">{null}</DensityProvider>
        </DensityProvider>
      ) : null}
    </DensityProvider>
  )
}

describe('DensityProvider — nested (web)', () => {
  it("shows a nested provider's density while it is mounted and hands back the root's after", () => {
    const { rerender } = render(<NestedRoot root="compact" nested={false} />)
    expect(density()).toBe('compact')

    rerender(<NestedRoot root="compact" nested />)
    expect(density()).toBe('comfortable')

    rerender(<NestedRoot root="compact" nested={false} />)
    expect(density()).toBe('compact')
  })

  it('hands back the root density as it is at unmount, not as it was at mount', () => {
    const { rerender } = render(<NestedRoot root="compact" nested />)
    rerender(<NestedRoot root="regular" nested />)

    rerender(<NestedRoot root="regular" nested={false} />)

    expect(density()).toBe('regular')
  })

  it('hands back the root density when a middle provider goes with its child', () => {
    const { rerender } = render(<ThreeLevelRoot inner={false} />)
    rerender(<ThreeLevelRoot inner />)

    rerender(<ThreeLevelRoot inner={false} />)

    expect(density()).toBe('compact')
  })

  it('leaves no data-density once the whole tree unmounts', () => {
    const { rerender, unmount } = render(<NestedRoot root="compact" nested={false} />)
    rerender(<NestedRoot root="compact" nested />)
    expect(density()).toBe('comfortable')

    unmount()

    expect(density()).toBeNull()
  })
})
