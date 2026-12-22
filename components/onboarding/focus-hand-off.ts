import { Platform, type View } from 'react-native'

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
