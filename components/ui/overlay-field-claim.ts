import { createContext, useContext, useLayoutEffect } from 'react'

/** Provided by an opening Dialog or AlertDialog on native, to hear that a field of its own takes focus. */
export const OverlayFieldClaimContext = createContext<(() => void) | null>(null)

/**
 * A field that focuses itself on mount tells the overlay it opens in, before the overlay's open
 * effect runs (layout effects precede it), so the overlay leaves the keyboard to that field.
 */
export function useClaimOverlayFieldFocus(autoFocus: boolean | null | undefined): void {
  const claim = useContext(OverlayFieldClaimContext)
  useLayoutEffect(() => {
    if (autoFocus === true) claim?.()
  }, [autoFocus, claim])
}
