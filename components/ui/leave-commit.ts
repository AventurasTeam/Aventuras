import type { ComponentProps } from 'react'
import { Platform, type TextInput } from 'react-native'

type TextInputProps = ComponentProps<typeof TextInput>
type LeaveHandlers = Pick<TextInputProps, 'onBlur' | 'onEndEditing'>

/**
 * Hands `commit` the field's own text as the field is left: the text a render closed over can lack
 * the last key. Native's blur names no text, and RN Web never calls `onEndEditing`.
 */
export function leaveCommitProps(commit: (text: string) => void): LeaveHandlers {
  if (Platform.OS === 'web') {
    // RN Web adds the text; the type is React Native's.
    return { onBlur: (event) => commit((event.nativeEvent as unknown as { text: string }).text) }
  }
  return { onEndEditing: (event) => commit(event.nativeEvent.text) }
}
