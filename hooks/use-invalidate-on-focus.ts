import { NavigationContext } from '@react-navigation/native'
import { useQueryClient, type QueryKey } from '@tanstack/react-query'
import { useContext, useEffect, useRef } from 'react'

/**
 * Marks the queries under `queryKey` stale each time the calling screen gains focus: the app's
 * query client refetches nothing on its own. With no navigator, as in Storybook, it does nothing.
 */
export function useInvalidateOnFocus(queryKey: QueryKey | null): void {
  const navigation = useContext(NavigationContext)
  const client = useQueryClient()
  // Read at the event: a key built at render is a new array each time, which would resubscribe.
  const keyRef = useRef(queryKey)
  useEffect(() => {
    keyRef.current = queryKey
  })
  useEffect(() => {
    if (navigation == null) return undefined
    return navigation.addListener('focus', () => {
      if (keyRef.current !== null) void client.invalidateQueries({ queryKey: keyRef.current })
    })
  }, [navigation, client])
}
