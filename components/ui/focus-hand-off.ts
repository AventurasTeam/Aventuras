import { useEffect, useRef, type RefObject } from 'react'
import { Platform, type View } from 'react-native'

import { canTakeFocus } from './focus-return'

/** Moves focus to `region` on web, where it has to be focusable (`tabIndex={-1}`). */
export function focusOnWeb(region: View | null): void {
  if (Platform.OS === 'web') (region as unknown as HTMLElement | null)?.focus()
}

// Focusable only until the focus moves on or a press lands in it: a click beside the controls of a
// focusable region focuses the region, and Page Down then scrolls nothing inside it.
function lendFocus(region: HTMLElement): void {
  const release = () => {
    region.removeEventListener('blur', onBlur)
    region.removeEventListener('pointerdown', release, true)
    region.removeAttribute('tabindex')
  }
  const onBlur = () => {
    // The window's own blur leaves the region the focus.
    if (document.activeElement !== region) release()
  }
  region.addEventListener('blur', onBlur)
  region.addEventListener('pointerdown', release, true)
  region.tabIndex = -1
  region.focus({ preventScroll: true })
  // A hidden region takes no focus, and so never blurs.
  if (document.activeElement !== region) release()
}

// A focused footer control that disables or unmounts drops focus on <body> (web): lend it to the
// card, which stays mounted. Focus anywhere else is left alone.
export function reclaimLostFocus(card: View | null): void {
  if (Platform.OS !== 'web' || card === null) return
  const active = document.activeElement
  if (active === null || active === document.body) lendFocus(card as unknown as HTMLElement)
}

/**
 * Web: when `shown` changes and what had the focus goes with it, `region` takes it, else the next
 * Tab starts from the top of the page. While the control that last had it stays, nothing moves.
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
