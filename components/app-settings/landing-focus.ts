import { AccessibilityInfo, Platform, type View } from 'react-native'

/** A landing is a go-to: web moves keyboard focus (the pane has scrolled), native the reader's. */
export function focusLanding(node: View): void {
  if (Platform.OS === 'web') {
    ;(node as unknown as Partial<HTMLElement>).focus?.({ preventScroll: true })
    return
  }
  AccessibilityInfo.sendAccessibilityEvent(node, 'focus')
}
