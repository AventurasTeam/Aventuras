import { createContext, useContext, useLayoutEffect } from 'react'

/** Provided by an opening native Dialog or AlertDialog, to hear one of its fields take focus. */
export const OverlayFieldClaimContext = createContext<(() => void) | null>(null)

/** An autofocusing field claims in a layout effect, ahead of the overlay's open effect. */
export function useClaimOverlayFieldFocus(autoFocus: boolean | null | undefined): void {
  const claim = useContext(OverlayFieldClaimContext)
  useLayoutEffect(() => {
    if (autoFocus === true) claim?.()
  }, [autoFocus, claim])
}
