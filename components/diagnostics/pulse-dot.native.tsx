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
// Half of the 1.5 s loop: up, then back down as the repeat reverses.
const HALF_CYCLE_MS = 750

export function PulseDot({ size, accessibilityLabel }: PulseDotProps): ReactElement {
  const progress = useSharedValue(0)
  useEffect(() => {
    progress.value = withRepeat(
      withTiming(1, { duration: HALF_CYCLE_MS, easing: Easing.inOut(Easing.ease) }),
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
  // `accessible` keeps Fabric from flattening the wrapper, and its label with it.
  return (
    <View accessible role="img" accessibilityLabel={accessibilityLabel} className="shrink-0">
      <Animated.View style={pulse}>
        <View className={cn('rounded-full bg-fg-muted', SIZE_CLASS[size])} />
      </Animated.View>
    </View>
  )
}
