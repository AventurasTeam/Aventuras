import { useNavigation, usePreventRemove, useRoute } from '@react-navigation/native'
import { useEffect, useRef } from 'react'

import { armUnsavedPop, storyLeavePop } from './leave-guard-chain'
import { useWindowCloseGuard, type LeaveRequest } from './use-window-close-guard'

/**
 * Extends a surface's unsaved-changes guard to navigator removal, the window,
 * and a reload (`useWindowCloseGuard`).
 *
 * Navigator actions are replayed exactly after the surface confirms leaving,
 * preserving the original pop/reset target.
 *
 * @param holdsLeave - Whether a leave must ask or wait: unsaved work, or a save that is out.
 * @param requestLeave - Runs its argument once the user confirms leaving.
 */
export function useUnsavedChangesGuard(holdsLeave: boolean, requestLeave: LeaveRequest): void {
  const navigation = useNavigation()
  const { key: routeKey } = useRoute()
  const requestLeaveRef = useRef(requestLeave)
  // Post-commit, not in render: React can discard a render pass, and the
  // reader below only fires on a later user gesture.
  useEffect(() => {
    requestLeaveRef.current = requestLeave
  })

  // Asks before the story-leave confirm: a pop it releases runs that check before replaying.
  usePreventRemove(holdsLeave, ({ data }) => {
    requestLeaveRef.current(() => {
      // A replayed pop names no route, so one released after another took this screen off the
      // stack would take the screen beneath too.
      const routes = navigation.getState()?.routes
      if (routes?.some((route) => route.key === routeKey) === false) return
      storyLeavePop(routeKey)(() => navigation.dispatch(data.action))
    })
  })
  useEffect(() => (holdsLeave ? armUnsavedPop(routeKey) : undefined), [holdsLeave, routeKey])

  useWindowCloseGuard(holdsLeave, requestLeave)
}
