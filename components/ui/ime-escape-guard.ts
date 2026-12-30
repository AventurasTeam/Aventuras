import { Platform } from 'react-native'

import { isComposing } from './ime'

/**
 * Marks an Escape that ends an IME composition as handled, for the whole window: Radix's layers
 * hear Escape on the document, ahead of the field, and close on one that nothing has marked.
 * Returns the unregister.
 */
export function registerImeEscapeGuard(): () => void {
  if (Platform.OS !== 'web' || typeof window === 'undefined') return () => {}
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key === 'Escape' && isComposing({ nativeEvent: event })) event.preventDefault()
  }
  window.addEventListener('keydown', onKeyDown, true)
  return () => window.removeEventListener('keydown', onKeyDown, true)
}
