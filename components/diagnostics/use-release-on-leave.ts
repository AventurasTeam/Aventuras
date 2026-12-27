import { NavigationContext } from '@react-navigation/native'
import { useContext, useEffect, useRef } from 'react'

import { useIsRouteFocused } from '@/hooks/use-is-route-focused'

/**
 * On unmount, releases the value held, if this route is focused. Callers needn't gate `held` on
 * focus.
 */
export function useReleaseOnLeave<T extends object>(
  held: T | null,
  release: (held: T) => void,
): void {
  const focused = useIsRouteFocused()
  const holds = useRef<T | null>(null)
  useEffect(() => {
    holds.current = focused ? held : null
  }, [held, focused])

  // At the event, not the render after it: a cover can unmount the caller before it renders again.
  const navigation = useContext(NavigationContext)
  useEffect(
    () =>
      navigation?.addListener('blur', () => {
        holds.current = null
      }),
    [navigation],
  )

  const latest = useRef(release)
  useEffect(() => {
    latest.current = release
  }, [release])
  useEffect(
    () => () => {
      if (holds.current !== null) latest.current(holds.current)
    },
    [],
  )
}
