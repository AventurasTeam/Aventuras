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

import { cn } from '@/lib/utils'

type PulseDotProps = { size: 'sm' | 'md'; accessibilityLabel: string }

const SIZE_CLASS: Record<PulseDotProps['size'], string> = { sm: 'size-2', md: 'size-[15px]' }
// Half of the 1.5 s loop: down, then back up as the repeat reverses.
const HALF_CYCLE_MS = 750

export function PulseDot({ size, accessibilityLabel }: PulseDotProps): ReactElement {
  // Starts at full: under reduce motion Reanimated holds an endless reversed repeat at its start.
  const progress = useSharedValue(1)
  useEffect(() => {
    progress.value = withRepeat(
      withTiming(0, { duration: HALF_CYCLE_MS, easing: Easing.inOut(Easing.ease) }),
      -1,
      true,
    )
    return () => cancelAnimation(progress)
  }, [progress])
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
        <View className={cn('rounded-full bg-fg-muted', SIZE_CLASS[size])} />
      </Animated.View>
    </View>
  )
}
