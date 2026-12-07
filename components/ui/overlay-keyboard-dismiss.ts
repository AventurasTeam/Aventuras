import { useCallback, useEffect, useRef } from 'react'

import { dismissKeyboard, isKeyboardVisible } from '@/lib/keyboard'

/**
 * Closes, as the overlay opens, a soft keyboard a field beneath it holds, as a Sheet does; a field
 * of the overlay's own that focuses itself claims the keyboard first (`OverlayFieldClaimContext`).
 * Runs once per mount, and the overlay's Portal mounts it on each open. Returns the claim.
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
