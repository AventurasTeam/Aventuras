import { useNavigationContainerRef } from 'expo-router'
import { useEffect } from 'react'

import { branchesStore, currentStoryStore } from '@/lib/stores'

import { storyOnStack } from './story-stack'
import { appStackOf, type StackContainer } from './use-replace-story-stack'

/**
 * Closes the open story once none of its screens is left on the stack (principles.md → Stack-aware
 * Return), so the root hosts keyed on it stop acting on a story the user has left.
 */
export function closeStoryLeftStack(
  container: Pick<StackContainer, 'isReady' | 'getRootState'>,
): void {
  const open = currentStoryStore.getCurrentStory()
  if (open == null || !container.isReady()) return
  const stack = appStackOf(container.getRootState())
  if (stack == null) return
  const storyBranches = branchesStore.getBranches(open.storyId)
  if (!storyOnStack(stack.routes, open.storyId, open.branchId, storyBranches)) {
    currentStoryStore.clear()
  }
}

// The container emits `state` after each commit, so a branch switch's reset and its publish of the
// new branch, made in one synchronous run, are both in place by the time this reads them.
export function useOpenStoryLifetime(): void {
  const container = useNavigationContainerRef()
  useEffect(() => container.addListener('state', () => closeStoryLeftStack(container)), [container])
}
