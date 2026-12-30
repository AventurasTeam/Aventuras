import { useEffect, useState } from 'react'
import { KeyboardEvents } from 'react-native-keyboard-controller'

/**
 * The soft keyboard's height in dp as `KeyboardInsetColumn` reserves it: from the moment it starts
 * to rise until it is all the way down, 0 otherwise. Always 0 on web.
 */
export function useKeyboardHeight(): number {
  const [height, setHeight] = useState(0)
  useEffect(() => {
    // Not React Native's own events, which miss a keyboard changing its size while up.
    const rise = KeyboardEvents.addListener('keyboardWillShow', (event) => setHeight(event.height))
    const down = KeyboardEvents.addListener('keyboardDidHide', () => setHeight(0))
    return () => {
      rise.remove()
      down.remove()
    }
  }, [])
  return height
}
