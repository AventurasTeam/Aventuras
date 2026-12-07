import type { ReactNode } from 'react'
import { useReanimatedKeyboardAnimation } from 'react-native-keyboard-controller'
import Animated, { useAnimatedStyle } from 'react-native-reanimated'

import { OverlayFieldClaimContext } from './overlay-field-claim'
import { useDismissKeyboardOnOpen } from './overlay-keyboard-dismiss'

/**
 * Fills the dialog overlay and reserves the soft keyboard's height below the panel, so the
 * panel centres in the space above the keyboard and its percentage cap shrinks with it.
 * Hand-driven off the animation hook, not the library's `KeyboardAvoidingView` — see
 * lessons-learned/kav-automatic-offset-animation-race.md. A keyboard already up when the dialog
 * opens closes unless a field of the dialog's own focuses itself.
 */
export function DialogKeyboardFrame({ children }: { children: ReactNode }) {
  const keyboard = useReanimatedKeyboardAnimation()
  const claimFieldFocus = useDismissKeyboardOnOpen()
  const style = useAnimatedStyle(() => ({
    flex: 1,
    alignSelf: 'stretch',
    alignItems: 'center',
    justifyContent: 'center',
    // `height` runs negative while the keyboard is up.
    paddingBottom: -keyboard.height.get(),
  }))
  return (
    <Animated.View style={style}>
      <OverlayFieldClaimContext.Provider value={claimFieldFocus}>
        {children}
      </OverlayFieldClaimContext.Provider>
    </Animated.View>
  )
}
