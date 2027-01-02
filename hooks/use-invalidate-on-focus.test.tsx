// @vitest-environment jsdom
import { NavigationContext } from '@react-navigation/native'
import { QueryClientProvider, type QueryKey } from '@tanstack/react-query'
import { act, cleanup, renderHook } from '@testing-library/react'
import type { ComponentProps, ReactNode } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { stubNavigation } from '@/hooks/stub-navigation'
import { createQueryClient } from '@/lib/cache'

import { useInvalidateOnFocus } from './use-invalidate-on-focus'

// Stubbed: the real package reaches react-native's Flow source, which the unit bundler can't parse.
vi.mock('@react-navigation/native', async () => {
  const { createContext } = await import('react')
  return { NavigationContext: createContext<unknown>(undefined) }
})

type NavigationValue = ComponentProps<typeof NavigationContext.Provider>['value']
type Props = { queryKey: QueryKey | null }

function mountHook(queryKey: QueryKey | null) {
  const navigation = stubNavigation(true)
  const client = createQueryClient()
  const invalidate = vi.spyOn(client, 'invalidateQueries')
  const initialProps: Props = { queryKey }
  const { rerender, unmount } = renderHook((props: Props) => useInvalidateOnFocus(props.queryKey), {
    initialProps,
    wrapper: ({ children }: { children: ReactNode }) => (
      <NavigationContext.Provider value={navigation.value as unknown as NavigationValue}>
        <QueryClientProvider client={client}>{children}</QueryClientProvider>
      </NavigationContext.Provider>
    ),
  })
  return {
    navigation,
    unmount,
    show: (next: QueryKey | null) => rerender({ queryKey: next }),
    emit: (event: 'focus' | 'blur') => act(() => navigation.emit(event)),
    invalidated: () => invalidate.mock.calls.map(([filters]) => filters?.queryKey),
  }
}

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

describe('useInvalidateOnFocus', () => {
  it('marks its key stale each time the screen gains focus, and not as it loses it', () => {
    const mounted = mountHook(['lead', 'br_1'])
    mounted.emit('blur')
    expect(mounted.invalidated()).toEqual([])

    mounted.emit('focus')
    mounted.emit('blur')
    mounted.emit('focus')
    expect(mounted.invalidated()).toEqual([
      ['lead', 'br_1'],
      ['lead', 'br_1'],
    ])
  })

  it('goes by the key of the last render, over one subscription', () => {
    const mounted = mountHook(['lead', 'br_1'])
    mounted.show(['lead', 'br_2'])
    expect(mounted.navigation.listenerCount()).toBe(1)

    mounted.emit('focus')
    expect(mounted.invalidated()).toEqual([['lead', 'br_2']])
  })

  it('does nothing while it has no key', () => {
    const mounted = mountHook(null)
    mounted.emit('focus')
    expect(mounted.invalidated()).toEqual([])

    mounted.show(['lead', 'br_1'])
    mounted.emit('focus')
    expect(mounted.invalidated()).toEqual([['lead', 'br_1']])
  })

  it('stops listening once its screen has gone', () => {
    const mounted = mountHook(['lead', 'br_1'])
    mounted.unmount()
    expect(mounted.navigation.listenerCount()).toBe(0)
  })

  it('renders with no navigator around it', () => {
    const client = createQueryClient()
    expect(() =>
      renderHook(() => useInvalidateOnFocus(['lead', 'br_1']), {
        wrapper: ({ children }: { children: ReactNode }) => (
          <QueryClientProvider client={client}>{children}</QueryClientProvider>
        ),
      }),
    ).not.toThrow()
  })
})
