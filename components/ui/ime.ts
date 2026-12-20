import { Platform, type TextInputKeyPressEvent } from 'react-native'

// RN-Web's own submit guard reads both signals; 229 is the key code an IME's confirming Enter can
// carry with isComposing already false.
const IME_KEY_CODE = 229

/** Whether a key press belongs to an IME composition, so its Enter confirms text, not a submit. */
export function isComposing({ nativeEvent }: TextInputKeyPressEvent): boolean {
  return (
    ('isComposing' in nativeEvent && nativeEvent.isComposing === true) ||
    ('keyCode' in nativeEvent && nativeEvent.keyCode === IME_KEY_CODE)
  )
}

/**
 * For `onKeyPress`: runs `submit` on a plain Enter on web, where RN-Web blurs a single-line field
 * after Enter whatever `submitBehavior` says; native submits through `onSubmitEditing`. Called from
 * the handler, not render, so a `submit` that reads refs stays compiler-safe.
 */
export function webSubmitOnEnter(event: TextInputKeyPressEvent, submit: () => void): void {
  if (Platform.OS !== 'web' || event.nativeEvent.key !== 'Enter' || isComposing(event)) return
  event.preventDefault?.()
  submit()
}
