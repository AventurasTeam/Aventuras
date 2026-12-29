import { useRouter } from 'expo-router'
import { useEffect } from 'react'
import { Platform } from 'react-native'

import { blockingOverlaysStore } from '@/lib/stores'

import { mouseBackStep } from './mouse-back-step'
import { isMouseBackInert } from './use-inert-mouse-back'

const BACK_BUTTON = 3
const FORWARD_BUTTON = 4

function isHistoryButton(event: MouseEvent): boolean {
  return event.button === BACK_BUTTON || event.button === FORWARD_BUTTON
}

function isBackHeld(): boolean {
  return isMouseBackInert() || blockingOverlaysStore.isBlocked()
}

/**
 * The mouse's Back and Forward, on web. Electron pops history on their mouseup, and expo-router
 * answers the pop with a reset at the root that no `usePreventRemove` sees, so both are
 * cancelled, and their press reaches no surface. Back runs the focused screen's step, or the
 * router's own guarded back where the screen has none, unless an overlay is up or a surface holds
 * it inert; Forward does nothing.
 */
export function useMouseHistoryButtons(): void {
  const router = useRouter()
  useEffect(() => {
    if (Platform.OS !== 'web' || typeof window === 'undefined') return undefined
    // An open surface closes on an outside press or on focus leaving it, so by the mouseup nothing
    // would be up and Back would leave the screen under it. With nothing up the focus may go: a
    // field that commits on blur has to do it before the mouseup asks the leave guard.
    const onPointerDown = (event: PointerEvent) => {
      if (isHistoryButton(event)) event.stopPropagation()
    }
    const onMouseDown = (event: MouseEvent) => {
      if (isHistoryButton(event) && isBackHeld()) event.preventDefault()
    }
    const onMouseUp = (event: MouseEvent) => {
      if (!isHistoryButton(event)) return
      event.preventDefault()
      if (event.button !== BACK_BUTTON) return
      if (isBackHeld()) return
      // Ahead of canGoBack: Onboarding opens at the root and still has a step.
      const step = mouseBackStep()
      if (step !== null) step()
      else if (router.canGoBack()) router.back()
    }
    window.addEventListener('pointerdown', onPointerDown, true)
    window.addEventListener('mousedown', onMouseDown, true)
    window.addEventListener('mouseup', onMouseUp, true)
    return () => {
      window.removeEventListener('pointerdown', onPointerDown, true)
      window.removeEventListener('mousedown', onMouseDown, true)
      window.removeEventListener('mouseup', onMouseUp, true)
    }
  }, [router])
}
