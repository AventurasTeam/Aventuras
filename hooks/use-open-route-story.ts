import { useIsFocused } from '@react-navigation/native'
import { useNavigationContainerRef, useRouter } from 'expo-router'
import { createElement, useCallback, useEffect, useState, type JSX } from 'react'

import { StoryLeaveDialog } from '@/components/compounds/story-leave-dialog'
import { readerHref } from '@/components/reader/reader-href'
import { loadOpenStory, type LoadOpenStoryResult } from '@/lib/actions'
import { db, runInTransaction } from '@/lib/db'
import { logger } from '@/lib/diagnostics'
import {
  branchesStore,
  cancelStoryRuns,
  currentStoryStore,
  generationStore,
  isStoryBusy,
  readBranchStoryId,
  type OpenStory,
} from '@/lib/stores'
import { messageOf } from '@/lib/thrown'

import { isInStoryRoute, isStoryRoute } from './story-stack'
import { dropStackRoutes } from './use-replace-story-stack'

const ctx = { db, runInTransaction }
const alwaysCurrent = () => true

type Pending = { busy: OpenStory; proceed: () => void }

/**
 * Opens an in-story route's branch. While the open story is busy, another story's branch waits
 * behind the story-leave dialog (principles.md → Affordance loci): Cancel & leave cancels its
 * runs, waits for idle, then loads, and so does a story that goes idle first; Stay goes back, and
 * the promise never settles. Another story opened drops every other story's screens from the stack
 * (principles.md → Stack-aware Return).
 */
export function useOpenRouteStory(): {
  openRouteStory: (
    branchId: string,
    isCurrentRequest?: () => boolean,
  ) => Promise<LoadOpenStoryResult>
  dialog: JSX.Element | null
} {
  const router = useRouter()
  const container = useNavigationContainerRef()
  const isFocused = useIsFocused()
  const [pending, setPending] = useState<Pending | null>(null)
  const [leaving, setLeaving] = useState(false)

  const openRouteStory = useCallback(
    async (branchId: string, isCurrentRequest = alwaysCurrent): Promise<LoadOpenStoryResult> => {
      const open = currentStoryStore.getCurrentStory()
      if (open != null && isStoryBusy(generationStore.getTxState(), open.storyId, open.branchId)) {
        const storyId = await readBranchStoryId(db, branchId)
        if (!isCurrentRequest()) return { status: 'cancelled' }
        // A gone branch asks too: its failed open leaves for the story list past the busy story.
        if (storyId !== open.storyId)
          await new Promise<void>((proceed) => setPending({ busy: open, proceed }))
      }
      const result = await loadOpenStory(branchId, ctx, isCurrentRequest)
      if (result.status === 'ok' && result.storyId !== open?.storyId) {
        const { storyId, branchId: openedBranchId } = result
        const storyBranches = branchesStore.getBranches(storyId)
        dropStackRoutes(
          container,
          (route) =>
            isInStoryRoute(route.name) &&
            !isStoryRoute(route, storyId, openedBranchId, storyBranches),
        )
      }
      return result
    },
    [container],
  )

  const stay = useCallback(() => {
    if (pending == null) return
    setPending(null)
    if (router.canGoBack()) router.back()
    else router.replace(readerHref(pending.busy.branchId))
  }, [pending, router])

  const confirmLeave = useCallback(() => {
    if (pending == null || leaving) return
    const { busy, proceed } = pending
    setLeaving(true)
    cancelStoryRuns(busy.storyId, busy.branchId).then(
      () => {
        setLeaving(false)
        setPending(null)
        proceed()
      },
      (error: unknown) => {
        setLeaving(false)
        logger.error('app.story_leave_cancel_failed', {
          storyId: busy.storyId,
          branchId: busy.branchId,
          error: messageOf(error),
        })
      },
    )
  }, [pending, leaving])

  // The confirm, not `proceed`: its cancel also waits out a turn's body past the run. Gated on
  // focus: a covered screen would swap the open story under the one above it.
  const wentIdle = generationStore.useGeneration(
    (s) => pending != null && !isStoryBusy(s.txState, pending.busy.storyId, pending.busy.branchId),
  )
  useEffect(() => {
    if (wentIdle && isFocused) confirmLeave()
  }, [wentIdle, isFocused, confirmLeave])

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
  return { openRouteStory, dialog }
}
