import { useFocusEffect } from 'expo-router'
import { useCallback, useRef } from 'react'
import { BackHandler, Platform } from 'react-native'

import { blockingOverlaysStore } from '@/lib/stores'

import { holdMouseBackStep } from './mouse-back-step'

/**
 * Back for a master-detail surface: Android's hardware Back, and the mouse's on web. While the
 * screen has the focus and `canCollapse` is true, Back runs `onCollapse` and goes no further;
 * while false it falls through to the default route-pop. Pass "detail is open" for the plain
 * phone case, or a constant `true` where the surface must own every back: a route guarding
 * unsaved changes has to intercept on tablet / desktop too, where no collapse state exists.
 *
 * Lives in a route-level hook rather than in `MasterDetailLayout` because
 * `useFocusEffect` needs a navigation context, and the shell renders in
 * Storybook without one — calling it there would throw.
 */
export function useMasterDetailBack(canCollapse: boolean, onCollapse: () => void): void {
  // Latest-ref so the effect re-subscribes only when canCollapse flips, not on
  // every render that hands us a fresh onCollapse closure.
  const onCollapseRef = useRef(onCollapse)
  onCollapseRef.current = onCollapse

  useFocusEffect(
    useCallback(() => {
      // Never BackHandler here: RN-Web's shim logs an error on every subscribe.
      // `useMouseHistoryButtons` runs the step, after its own overlay check.
      if (Platform.OS === 'web')
        return canCollapse ? holdMouseBackStep(() => onCollapseRef.current()) : undefined
      if (Platform.OS !== 'android') return undefined
      const onHardwareBack = () => {
        // An overlay that mounted before this surface focused registered first, so this
        // handler would run ahead of its own; yield and let the overlay close itself.
        if (blockingOverlaysStore.isBlocked()) return false
        if (!canCollapse) return false
        onCollapseRef.current()
        return true
      }
      const sub = BackHandler.addEventListener('hardwareBackPress', onHardwareBack)
      return () => sub.remove()
    }, [canCollapse]),
  )
}
