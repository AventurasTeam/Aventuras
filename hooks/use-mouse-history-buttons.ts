import { useRouter } from 'expo-router'
import { useEffect } from 'react'
import { Platform } from 'react-native'

import { blockingOverlaysStore } from '@/lib/stores'

import { mouseBackStep } from './mouse-back-step'
import { isMouseBackInert } from './use-inert-mouse-back'

const BACK_BUTTON = 3
const FORWARD_BUTTON = 4

/**
 * The mouse's Back and Forward, on web. Electron pops history on their mouseup, and expo-router
 * answers the pop with a reset at the root that no `usePreventRemove` sees, so both are
 * cancelled. Back runs the focused screen's step, or the router's own guarded back where the
 * screen has none, unless an overlay is up or a surface holds it inert; Forward does nothing.
 */
export function useMouseHistoryButtons(): void {
  const router = useRouter()
  useEffect(() => {
    if (Platform.OS !== 'web' || typeof window === 'undefined') return undefined
    const onMouseUp = (event: MouseEvent) => {
      if (event.button !== BACK_BUTTON && event.button !== FORWARD_BUTTON) return
      event.preventDefault()
      if (event.button !== BACK_BUTTON) return
      if (isMouseBackInert() || blockingOverlaysStore.isBlocked()) return
      // Ahead of canGoBack: Onboarding opens at the root and still has a step.
      const step = mouseBackStep()
      if (step !== null) step()
      else if (router.canGoBack()) router.back()
    }
    window.addEventListener('mouseup', onMouseUp, true)
    return () => window.removeEventListener('mouseup', onMouseUp, true)
  }, [router])
}
