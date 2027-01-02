import { Platform } from 'react-native'

const WEB = Platform.OS === 'web' && typeof document !== 'undefined'

const keysDown = new Set<string>()
if (WEB) {
  document.addEventListener('keydown', (event) => keysDown.add(event.key), true)
  document.addEventListener('keyup', (event) => keysDown.delete(event.key), true)
  // A release outside the window sends no keyup.
  window.addEventListener('blur', () => keysDown.clear())
}

/**
 * Drops a held key's remaining auto-repeat, up to its release or the window's blur. A keydown that moves focus hands
 * the repeats to the new target, and a button there clicks on each
 * (lessons-learned/keydown-focus-move-hands-off-key-repeat.md). A key that is up already, as when
 * its submit waited for the field's text, has none left.
 */
export function swallowKeyRepeats(key: string): void {
  if (!WEB || !keysDown.has(key)) return
  // Every keydown of the key before its release is a repeat; the flag isn't checked, so a
  // synthetic repeat (user-event's) is dropped too.
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key !== key) return
    event.preventDefault()
    event.stopPropagation()
  }
  const onKeyUp = (event: KeyboardEvent) => {
    if (event.key === key) stop()
  }
  const stop = () => {
    document.removeEventListener('keydown', onKeyDown, true)
    document.removeEventListener('keyup', onKeyUp, true)
    window.removeEventListener('blur', stop)
  }
  document.addEventListener('keydown', onKeyDown, true)
  document.addEventListener('keyup', onKeyUp, true)
  window.addEventListener('blur', stop)
}
