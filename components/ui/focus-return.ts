import { useLayoutEffect, useRef, type RefObject } from 'react'
import { Platform } from 'react-native'

/** Where an overlay can return focus as it closes, best first; a null is skipped. */
type FocusOrigins = readonly (HTMLElement | null)[]

// overlays.md → Close focus: an overlay that closes hands these on to the dialog its entry opens in
// the same breath, whose own opener has unmounted by then.
const HANDOFF_MS = 2000
let handed: { origins: FocusOrigins; at: number } | null = null
/** The `dataSet` key an overlay sets while it closes but stays mounted. */
export const OVERLAY_CLOSING = 'overlayClosing'

// The overlays open now, innermost last.
const openOverlays: { origins: () => FocusOrigins }[] = []

function focusedElement(): HTMLElement | null {
  if (Platform.OS !== 'web' || typeof document === 'undefined') return null
  const active = document.activeElement
  return active instanceof HTMLElement && active !== document.body ? active : null
}

export function canTakeFocus(element: HTMLElement | null | undefined): element is HTMLElement {
  return (
    element != null &&
    element.isConnected &&
    !element.matches(':disabled') &&
    element.closest('[data-overlay-closing]') == null &&
    // A screen the stack keeps mounted beneath the current one is hidden; focus never goes there.
    // CSS visibility isn't in checkVisibility's default checks, and a hidden element won't focus.
    element.checkVisibility?.({ visibilityProperty: true }) !== false
  )
}

function handOff(origins: FocusOrigins): void {
  if (origins.some((origin) => origin != null)) handed = { origins, at: Date.now() }
}

function takeHandedOff(): FocusOrigins {
  const offer = handed
  handed = null
  return offer != null && Date.now() - offer.at < HANDOFF_MS ? offer.origins : []
}

type DialogOrigins = {
  /** From `useDialogFocusReturn`. */
  openedFrom: RefObject<FocusOrigins>
  returnFocusTo?: RefObject<unknown>
}

// Close focus steps 2 to 4, read at the close: what a dialog names can change while it is open.
function dialogOrigins({ openedFrom, returnFocusTo }: DialogOrigins): FocusOrigins {
  const named = returnFocusTo?.current
  const onWeb = Platform.OS === 'web' && named instanceof HTMLElement
  return [onWeb ? named : null, ...openedFrom.current]
}

/**
 * Rendered first inside an overlay's content, which mounts as it opens: hands the overlay's origins
 * off as it unmounts, before any dialog opened in the same commit reads them. A dialog passes its
 * own; the rest have what held focus here, since this layout effect runs before they move it.
 */
export function FocusOrigin({ openedFrom, returnFocusTo }: Partial<DialogOrigins>): null {
  useLayoutEffect(() => {
    const focused = [focusedElement()]
    const overlay = {
      origins: () => (openedFrom == null ? focused : dialogOrigins({ openedFrom, returnFocusTo })),
    }
    openOverlays.push(overlay)
    return () => {
      openOverlays.splice(openOverlays.indexOf(overlay), 1)
      handOff(overlay.origins())
    }
  }, [openedFrom, returnFocusTo])
  return null
}

/**
 * Close focus steps 3 and 4, read as a surface opens: what holds focus now, then the origins of the
 * overlays it opened from, still open or closed in the same breath. Takes any hand-off, so a stale
 * one never reaches a later surface.
 */
export function focusOpeners(): (HTMLElement | null)[] {
  const handedOff = takeHandedOff()
  const open = openOverlays.toReversed().flatMap((overlay) => overlay.origins())
  return [focusedElement(), ...open, ...handedOff]
}

/** The first that can take focus now: connected, enabled, visible, not in a closing overlay. */
export function firstFocusable(
  elements: readonly (HTMLElement | null | undefined)[],
): HTMLElement | null {
  return elements.find(canTakeFocus) ?? null
}

type AutoFocusHandler = (event: Event) => void

/**
 * A dialog's close focus: the consumer's own `onCloseAutoFocus` first; else `returnFocusTo`; else
 * what held focus when it opened; else the origins of the overlays it opened from, closed in the
 * same breath or still exiting; else nothing.
 */
export function useDialogFocusReturn({
  open,
  returnFocusTo,
  onCloseAutoFocus,
}: {
  open: boolean
  returnFocusTo?: RefObject<unknown>
  onCloseAutoFocus?: AutoFocusHandler
}): {
  /** For the `FocusOrigin` in its content. */
  openedFrom: RefObject<FocusOrigins>
  onCloseAutoFocus: AutoFocusHandler
} {
  const openedFrom = useRef<FocusOrigins>([])
  // Read as `open` flips, before the portal mounts the content: an `autoFocus` field there takes
  // focus first, and Radix then skips `onOpenAutoFocus`. A sheet mid-exit is still open here.
  useLayoutEffect(() => {
    if (open) openedFrom.current = focusOpeners()
  }, [open])
  return {
    openedFrom,
    onCloseAutoFocus: (event) => {
      onCloseAutoFocus?.(event)
      const from = dialogOrigins({ openedFrom, returnFocusTo })
      openedFrom.current = []
      if (event.defaultPrevented) return
      const target = firstFocusable(from)
      if (target == null) return
      event.preventDefault()
      target.focus()
    },
  }
}
