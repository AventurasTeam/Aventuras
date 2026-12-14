import { useIsFocused } from '@react-navigation/native'
import { useRouter } from 'expo-router'
import { createElement, useCallback, useState, type JSX } from 'react'

import { StoryLeaveDialog } from '@/components/compounds/story-leave-dialog'
import { readerHref } from '@/components/reader/reader-href'
import { loadOpenStory, type LoadOpenStoryResult } from '@/lib/actions'
import { db, runInTransaction } from '@/lib/db'
import { logger } from '@/lib/diagnostics'
import {
  cancelStoryRuns,
  currentStoryStore,
  generationStore,
  isStoryBusy,
  readBranchStoryId,
  type OpenStory,
} from '@/lib/stores'

const ctx = { db, runInTransaction }
const alwaysCurrent = () => true

export type OpenRouteStoryResult = LoadOpenStoryResult | { status: 'stayed' }

type Pending = { busy: OpenStory; answer: (leave: boolean) => void }

/**
 * Opens an in-story route's branch, the reader's and the cold-mounted surfaces' one way in. While
 * the open story is busy (the leave guard's rule), another story's branch waits behind the
 * story-leave dialog (principles.md → Affordance loci): Cancel & leave cancels the open story's
 * runs, waits until it is idle, then loads; Stay loads nothing and goes back.
 */
export function useOpenRouteStory(): {
  openRouteStory: (
    branchId: string,
    isCurrentRequest?: () => boolean,
  ) => Promise<OpenRouteStoryResult>
  dialog: JSX.Element | null
} {
  const router = useRouter()
  const isFocused = useIsFocused()
  const [pending, setPending] = useState<Pending | null>(null)
  const [leaving, setLeaving] = useState(false)

  const openRouteStory = useCallback(
    async (branchId: string, isCurrentRequest = alwaysCurrent): Promise<OpenRouteStoryResult> => {
      const open = currentStoryStore.getCurrentStory()
      if (open != null && isStoryBusy(generationStore.getTxState(), open.storyId, open.branchId)) {
        const storyId = await readBranchStoryId(db, branchId)
        if (!isCurrentRequest()) return { status: 'cancelled' }
        if (storyId != null && storyId !== open.storyId) {
          const leave = await new Promise<boolean>((answer) => setPending({ busy: open, answer }))
          if (!leave) return { status: 'stayed' }
          if (!isCurrentRequest()) return { status: 'cancelled' }
        }
      }
      return loadOpenStory(branchId, ctx, isCurrentRequest)
    },
    [],
  )

  const stay = useCallback(() => {
    if (pending == null) return
    setPending(null)
    pending.answer(false)
    if (router.canGoBack()) router.back()
    else router.replace(readerHref(pending.busy.branchId))
  }, [pending, router])

  const confirmLeave = useCallback(() => {
    if (pending == null || leaving) return
    const { busy, answer } = pending
    setLeaving(true)
    cancelStoryRuns(busy.storyId, busy.branchId).then(
      () => {
        setLeaving(false)
        setPending(null)
        answer(true)
      },
      (error: unknown) => {
        setLeaving(false)
        logger.error('app.story_leave_cancel_failed', {
          storyId: busy.storyId,
          branchId: busy.branchId,
          error: error instanceof Error ? error.message : String(error),
        })
      },
    )
  }, [pending, leaving])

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
