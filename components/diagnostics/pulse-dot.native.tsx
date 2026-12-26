import { useEffect, type ReactElement } from 'react'
import { View } from 'react-native'
import Animated, {
  cancelAnimation,
  Easing,
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withTiming,
} from 'react-native-reanimated'

import { useIsRouteFocused } from '@/hooks/use-is-route-focused'

import { usePulseDotClass, type PulseDotProps } from './pulse-dot-shared'

// Half of the 1.5 s loop: down, then back up as the repeat reverses.
const HALF_CYCLE_MS = 750

export function PulseDot({ size, accessibilityLabel }: PulseDotProps): ReactElement {
  const dotClass = usePulseDotClass(size)
  // Starts at full: under reduce motion Reanimated holds an endless reversed repeat at its start.
  const progress = useSharedValue(1)
  // Under another screen it would go on drawing every frame.
  const routeFocused = useIsRouteFocused()
  useEffect(() => {
    if (!routeFocused) return undefined
    // The loop runs between where it starts and 0, and a cancelled one stops anywhere.
    progress.value = 1
    progress.value = withRepeat(
      withTiming(0, { duration: HALF_CYCLE_MS, easing: Easing.inOut(Easing.ease) }),
      -1,
      true,
    )
    return () => cancelAnimation(progress)
  }, [progress, routeFocused])
  const pulse = useAnimatedStyle(() => ({
    opacity: 0.4 + 0.6 * progress.value,
    transform: [{ scale: 1 + 0.05 * progress.value }],
  }))
  // NativeWind drops a className on Animated.View: the dot's classes live on the inner View.
  // Not flattened by Fabric, and no focus stop of its own: a row's press reads the label in its name.
  return (
    <View
      collapsable={false}
      role="img"
      accessibilityLabel={accessibilityLabel}
      className="shrink-0"
    >
      <Animated.View style={pulse}>
        <View className={dotClass} />
      </Animated.View>
    </View>
  )
}
