import type { ReactNode } from 'react'
import { useKeyboardContext } from 'react-native-keyboard-controller'
import Animated, { useAnimatedStyle } from 'react-native-reanimated'

import { OverlayFieldClaimContext } from './overlay-field-claim'
import { useDismissKeyboardOnOpen } from './overlay-keyboard-dismiss'

/**
 * Reserves the soft keyboard's height below the panel, so it centres above the keyboard and its
 * percentage cap shrinks. Not `KeyboardAvoidingView`: lessons-learned/kav-automatic-offset-
 * animation-race.md. A keyboard already up on open closes unless a field of the dialog focuses.
 */
export function DialogKeyboardFrame({ children }: { children: ReactNode }) {
  // useReanimatedKeyboardAnimation would also claim the window's resize mode, which the root owns
  // (lessons-learned/keyboard-resize-mode-must-be-claimed.md).
  const keyboard = useKeyboardContext().reanimated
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
