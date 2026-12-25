import { useEffect, type ReactElement } from 'react'
import { StyleSheet, View } from 'react-native'
import Animated, {
  cancelAnimation,
  Easing,
  ReduceMotion,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated'

import { POINTER_EVENTS_NONE } from '@/constants/styles'
import { useTheme } from '@/lib/themes'

import { FOCUS_TINT_MS, type FocusTintProps } from './focus-tint-shared'

export { FOCUS_TINT_MS } from './focus-tint-shared'

function TintLayer(): ReactElement {
  const { theme } = useTheme()
  const opacity = useSharedValue(theme.mode === 'dark' ? theme.landedTintShare : 1)
  useEffect(() => {
    opacity.value = withTiming(0, {
      duration: FOCUS_TINT_MS,
      easing: Easing.out(Easing.ease),
      // motion.md: an opacity fade stays under reduced motion; Reanimated would skip it.
      reduceMotion: ReduceMotion.Never,
    })
    return () => cancelAnimation(opacity)
  }, [opacity])
  const fade = useAnimatedStyle(() => ({ opacity: opacity.value }))
  // NativeWind drops a className on Animated.View: the colour's class lives on the inner View.
  return (
    <Animated.View
      testID="diagnostics-focus-tint"
      style={[StyleSheet.absoluteFill, POINTER_EVENTS_NONE, fade]}
    >
      <View className="flex-1 bg-selection-bg" />
    </Animated.View>
  )
}

/** A row with an arrival's tint fading once behind it, from `active` turning true. */
export function FocusTint({ active, children }: FocusTintProps): ReactElement {
  return (
    <View>
      {active ? <TintLayer /> : null}
      {children}
    </View>
  )
}
