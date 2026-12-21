import { useCallback, useEffect, useRef } from 'react'

/**
 * One accepted pick per opening of an overlay whose rows close it: `claim()` is true for the
 * first pick after `open` turns true. A closing phone Sheet blocks pointer presses only once its
 * re-render commits, and never a keyboard's Enter, so a fast second tap or a repeated Enter would
 * otherwise run a row twice.
 */
export function useOncePerOpening(open: boolean): () => boolean {
  const claimed = useRef(false)
  useEffect(() => {
    if (open) claimed.current = false
  }, [open])
  return useCallback(() => {
    if (claimed.current) return false
    claimed.current = true
    return true
  }, [])
}
