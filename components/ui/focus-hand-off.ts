import { useEffect, useRef, type RefObject } from 'react'
import { Platform, type View } from 'react-native'

import { canTakeFocus } from './focus-return'

/** Moves focus to `region` on web, where it has to be focusable (`tabIndex={-1}`). */
export function focusOnWeb(region: View | null): void {
  if (Platform.OS === 'web') (region as unknown as HTMLElement | null)?.focus()
}

// A focused footer control that disables or unmounts drops focus on <body> (web): hand it to the
// card, which stays mounted. Focus anywhere else is left alone.
export function reclaimLostFocus(card: View | null): void {
  if (Platform.OS !== 'web') return
  const active = document.activeElement
  if (active === null || active === document.body) focusOnWeb(card)
}

// Focusable only while it holds the focus: with a `tabIndex` that stays, a click beside the region's
// controls would focus the region, and the arrow keys would stop scrolling the list inside it.
function lendFocus(region: HTMLElement): void {
  const release = () => {
    // The window's own blur: the region still has the focus there.
    if (document.activeElement === region) return
    region.removeEventListener('blur', release)
    region.removeAttribute('tabindex')
  }
  region.addEventListener('blur', release)
  region.tabIndex = -1
  region.focus({ preventScroll: true })
  // A hidden region takes no focus, and so never blurs.
  release()
}

/**
 * Web: when `shown` changes and what had the focus goes with it, `region` takes it, else the next
 * Tab starts from the top of the page. A focus still held, or let go by the user, stays as it is.
 * `region` needs `web:outline-none`.
 */
export function useReclaimLostFocus(region: RefObject<View | null>, shown: string): void {
  // Null until something takes the focus here, and always off web.
  const lastFocused = useRef<EventTarget | null>(null)
  useEffect(() => {
    if (Platform.OS !== 'web') return
    const note = ({ target }: FocusEvent) => {
      lastFocused.current = target
    }
    document.addEventListener('focusin', note)
    return () => document.removeEventListener('focusin', note)
  }, [])

  const last = useRef(shown)
  useEffect(() => {
    if (last.current === shown) return
    last.current = shown
    // A frame later: what the change itself focuses, and a dialog's own return, go first.
    const frame = requestAnimationFrame(() => {
      const element = region.current as unknown as HTMLElement | null
      const gone = lastFocused.current
      // Not `document.activeElement`: one just hidden or disabled still is that until a layout.
      if (element === null || !(gone instanceof HTMLElement) || canTakeFocus(gone)) return
      lendFocus(element)
    })
    return () => cancelAnimationFrame(frame)
  }, [region, shown])
}
