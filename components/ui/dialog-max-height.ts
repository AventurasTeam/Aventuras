import { Platform, useWindowDimensions } from 'react-native'

// The fixed overlay never scrolls, so an over-tall panel strands its header and actions off-screen:
// cap it and scroll inside. Native caps against the keyboard frame's space above the soft keyboard.
const MAX_HEIGHT_RATIO = 0.9
const NATIVE_MAX_HEIGHT = `${MAX_HEIGHT_RATIO * 100}%` as const

/** The `maxHeight` Dialog and AlertDialog give their panel. */
export function useDialogMaxHeight(): number | typeof NATIVE_MAX_HEIGHT {
  const { height } = useWindowDimensions()
  return Platform.OS === 'web' ? height * MAX_HEIGHT_RATIO : NATIVE_MAX_HEIGHT
}
