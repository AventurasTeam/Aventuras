import type { ReactNode } from 'react'
import { useReanimatedKeyboardAnimation } from 'react-native-keyboard-controller'
import Animated, { useAnimatedStyle } from 'react-native-reanimated'

/**
 * Fills the dialog overlay and reserves the soft keyboard's height below the panel, so the
 * panel centres in the space above the keyboard and its percentage cap shrinks with it.
 * Hand-driven off the animation hook, not the library's `KeyboardAvoidingView` — see
 * lessons-learned/kav-automatic-offset-animation-race.md.
 */
export function DialogKeyboardFrame({ children }: { children: ReactNode }) {
  const keyboard = useReanimatedKeyboardAnimation()
  const style = useAnimatedStyle(() => ({
    flex: 1,
    alignSelf: 'stretch',
    alignItems: 'center',
    justifyContent: 'center',
    // `height` runs negative while the keyboard is up.
    paddingBottom: -keyboard.height.get(),
  }))
  return <Animated.View style={style}>{children}</Animated.View>
}
