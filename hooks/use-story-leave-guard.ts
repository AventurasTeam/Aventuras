import {
  useIsFocused,
  useNavigation,
  useNavigationState,
  usePreventRemove,
  useRoute,
} from '@react-navigation/native'
import { createElement, useCallback, useEffect, useRef, useState, type JSX } from 'react'

import { StoryLeaveDialog } from '@/components/compounds/story-leave-dialog'
import { logger } from '@/lib/diagnostics'
import {
  branchesStore,
  cancelStoryRuns,
  generationStore,
  isStoryBusy,
  type TxState,
} from '@/lib/stores'
import { messageOf } from '@/lib/thrown'

import { isUnsavedPopArmed, registerStoryLeavePop } from './leave-guard-chain'
import { storyBeneath } from './story-stack'

// How long a leave does nothing once the dialog has closed by itself.
const MISSED_STAY_MS = 500

// No story or branch resolved: the story isn't the open one, so nothing on it can be in flight.
function storyBusy(txState: TxState, storyId: string | null, branchId: string | null): boolean {
  return storyId != null && branchId != null && isStoryBusy(txState, storyId, branchId)
}

/**
 * The story-leave abort-confirm (principles.md → Affordance loci) for one in-story route.
 * While the story is busy (a run on it, a pending turn on `branchId`, or a reversal), a back
 * that leaves none of the story's screens on the stack waits behind the dialog, and so does a
 * push passed through `guardLeave`. Cancel & leave cancels the story's runs, waits until it is
 * idle, then replays the leave. A story that goes idle first drops the leave, as Stay does; for
 * half a second a leave then does nothing, since a press meant for Stay lands on what it covered.
 */
export function useStoryLeaveGuard(
  storyId: string | null,
  branchId: string | null,
): {
  /** Runs `proceed` now, or after Cancel & leave while the story is busy. */
  guardLeave: (proceed: () => void) => void
  dialog: JSX.Element | null
} {
  const navigation = useNavigation()
  const isFocused = useIsFocused()
  const { key: routeKey } = useRoute()
  const storyBranches = branchesStore.useBranches(storyId, (rows) => rows)
  // A pop leaves unless one of the story's screens stays on the stack beneath this one.
  const popLeaves = useNavigationState(
    (state) =>
      storyId == null ||
      !storyBeneath(
        state.routes,
        state.routes.findIndex((route) => route.key === routeKey),
        storyId,
        branchId,
        storyBranches,
      ),
  )
  const inFlight = generationStore.useGeneration((s) => storyBusy(s.txState, storyId, branchId))
  const [pending, setPending] = useState<{ proceed: () => void } | null>(null)
  const [leaving, setLeaving] = useState(false)
  const [closedByItself, setClosedByItself] = useState(false)
  // From the render that sees the story idle, so no press slips in before the state says so.
  const leaveIgnored = closedByItself || (pending != null && !inFlight && !leaving)

  usePreventRemove(isFocused && popLeaves && (inFlight || leaveIgnored), ({ data }) => {
    // The route's unsaved guard asks first and runs the pop check below once it proceeds.
    if (isUnsavedPopArmed(routeKey)) return
    if (!storyBusy(generationStore.getTxState(), storyId, branchId)) return
    setPending({ proceed: () => navigation.dispatch(data.action) })
  })

  // Read when the unsaved guard releases a pop, a gesture after the render that set them.
  const popGateRef = useRef({ isFocused, popLeaves })
  useEffect(() => {
    popGateRef.current = { isFocused, popLeaves }
  })
  const popCheckRef = useRef((proceed: () => void) => proceed())
  useEffect(() => {
    popCheckRef.current = (proceed) => {
      const gate = popGateRef.current
      if (
        gate.isFocused &&
        gate.popLeaves &&
        storyBusy(generationStore.getTxState(), storyId, branchId)
      )
        setPending({ proceed })
      else proceed()
    }
  }, [storyId, branchId])
  useEffect(() => registerStoryLeavePop(routeKey, popCheckRef), [routeKey])

  const guardLeave = useCallback(
    (proceed: () => void) => {
      if (storyBusy(generationStore.getTxState(), storyId, branchId)) setPending({ proceed })
      else if (!leaveIgnored) proceed()
    },
    [storyId, branchId, leaveIgnored],
  )

  // Replayed later, a leave held on a screen that lost focus would navigate unasked; over a story
  // gone idle the dialog would warn of a run that has ended.
  useEffect(() => {
    if (pending == null || leaving || (isFocused && inFlight)) return
    setPending(null)
    if (isFocused) setClosedByItself(true)
  }, [pending, isFocused, inFlight, leaving])
  useEffect(() => {
    if (!closedByItself) return
    const timer = setTimeout(() => setClosedByItself(false), MISSED_STAY_MS)
    return () => clearTimeout(timer)
  }, [closedByItself])

  const stay = useCallback(() => setPending(null), [])
  const confirmLeave = useCallback(() => {
    if (pending == null || storyId == null || branchId == null || leaving) return
    const { proceed } = pending
    setLeaving(true)
    cancelStoryRuns(storyId, branchId).then(
      () => {
        setLeaving(false)
        setPending(null)
        proceed()
      },
      (error: unknown) => {
        setLeaving(false)
        logger.error('app.story_leave_cancel_failed', {
          storyId,
          branchId,
          error: messageOf(error),
        })
      },
    )
  }, [pending, storyId, branchId, leaving])

  // Gated on focus: a Stack keeps pushed-under screens mounted, and their portaled dialog
  // would float over the screen above (lessons-learned/portaled-overlay-outlives-screen-focus.md).
  const dialog = isFocused
    ? createElement(StoryLeaveDialog, {
        open: pending != null,
        leaving,
        onStay: stay,
        onConfirmLeave: confirmLeave,
      })
    : null
  return { guardLeave, dialog }
}
