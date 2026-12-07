import { useCallback, useEffect, useRef } from 'react'

import { dismissKeyboard, isKeyboardVisible } from '@/lib/keyboard'

/**
 * Closes, as the overlay opens, a soft keyboard held by a field beneath it, as a Sheet does; an own
 * field that focuses itself claims it first (`OverlayFieldClaimContext`). Once per mount (each
 * open). Returns the claim.
 */
export function useDismissKeyboardOnOpen(): () => void {
  const claimed = useRef(false)
  useEffect(() => {
    if (!claimed.current && isKeyboardVisible()) void dismissKeyboard()
  }, [])
  return useCallback(() => {
    claimed.current = true
  }, [])
}
