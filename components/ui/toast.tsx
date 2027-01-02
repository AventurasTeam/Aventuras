import { AlertCircle, AlertTriangle, CheckCircle, Info, X } from 'lucide-react-native'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { Platform, Pressable, View, type ViewStyle } from 'react-native'
import { Gesture, GestureDetector } from 'react-native-gesture-handler'
import {
  LinearTransition,
  SlideInUp,
  SlideOutUp,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
  withTiming,
} from 'react-native-reanimated'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { runOnJS } from 'react-native-worklets'

import { Icon } from '@/components/ui/icon'
import { Text } from '@/components/ui/text'
import { POINTER_EVENTS_BOX_NONE } from '@/constants/styles'
import { t } from '@/lib/i18n'
import { toastStore, type ToastItem, type ToastSeverity } from '@/lib/toast'
import { cn } from '@/lib/utils'

import { NativeOnlyAnimatedView } from './native-only-animated-view'

const DURATION_MS: Record<ToastSeverity, number> = {
  success: 3000,
  info: 5000,
  warning: 5000,
  error: 7000,
}

const ARIA_LIVE: Record<ToastSeverity, 'polite' | 'assertive'> = {
  success: 'polite',
  info: 'polite',
  warning: 'polite',
  error: 'assertive',
}

const ICON_BY_SEVERITY = {
  success: CheckCircle,
  error: AlertCircle,
  info: Info,
  warning: AlertTriangle,
} as const

const BG_BY_SEVERITY: Record<ToastSeverity, string> = {
  success: 'bg-success',
  error: 'bg-danger',
  info: 'bg-info',
  warning: 'bg-warning',
}

const FG_BY_SEVERITY: Record<ToastSeverity, string> = {
  success: 'text-success-fg',
  error: 'text-danger-fg',
  info: 'text-info-fg',
  warning: 'text-warning-fg',
}

// color.md → Focus: on a filled tone `--focus-ring` often equals the fill.
const RING_BY_SEVERITY: Record<ToastSeverity, string> = {
  success: 'focus-visible:ring-success-fg',
  error: 'focus-visible:ring-danger-fg',
  info: 'focus-visible:ring-info-fg',
  warning: 'focus-visible:ring-warning-fg',
}

// Dismiss fires at 50% of the toast's height or 50px of upward drag, whichever
// is smaller — so short toasts dismiss on a proportionally shorter swipe.
const DRAG_DISMISS_THRESHOLD_PX = 50

type ToastProps = {
  item: ToastItem
}

function Toast({ item }: ToastProps) {
  const dismiss = useCallback(() => toastStore.dismiss(item.id), [item.id])

  // Auto-dismiss timer. Cleared on manual dismiss / unmount.
  useEffect(() => {
    const timer = setTimeout(dismiss, DURATION_MS[item.severity])
    return () => clearTimeout(timer)
  }, [dismiss, item.severity])

  // Native swipe-up gesture — pan with dismiss threshold + spring
  // back below it. Reuses the Sheet primitive's drag pattern.
  const dragOffset = useSharedValue(0)
  // Measured on layout so the swipe threshold can scale with the toast's height.
  const toastHeight = useSharedValue(0)
  const animatedDragStyle = useAnimatedStyle(
    () => ({ transform: [{ translateY: dragOffset.value }] }),
    [dragOffset],
  )
  const panGesture = useMemo(
    () =>
      Gesture.Pan()
        .onUpdate((event) => {
          'worklet'
          // Only follow upward drags (negative translationY).
          dragOffset.value = Math.min(0, event.translationY)
        })
        .onEnd((event) => {
          'worklet'
          const threshold =
            toastHeight.value > 0
              ? Math.min(toastHeight.value * 0.5, DRAG_DISMISS_THRESHOLD_PX)
              : DRAG_DISMISS_THRESHOLD_PX
          if (event.translationY < -threshold) {
            dragOffset.value = withTiming(-200, { duration: 150 }, (finished?: boolean) => {
              'worklet'
              if (finished) runOnJS(dismiss)()
            })
            return
          }
          dragOffset.value = withSpring(0, {
            damping: 18,
            stiffness: 220,
            overshootClamping: true,
          })
        }),
    [dragOffset, dismiss, toastHeight],
  )

  const SeverityIcon = ICON_BY_SEVERITY[item.severity]
  const bg = BG_BY_SEVERITY[item.severity]
  const fg = FG_BY_SEVERITY[item.severity]
  const buttonFocus = Platform.select({
    web: cn('cursor-pointer outline-none focus-visible:ring-2', RING_BY_SEVERITY[item.severity]),
  })

  const inner = (
    <NativeOnlyAnimatedView
      entering={SlideInUp.duration(250)}
      exiting={SlideOutUp.duration(200)}
      layout={LinearTransition.duration(200)}
      style={Platform.select({ native: animatedDragStyle as ViewStyle })}
    >
      <View
        aria-live={ARIA_LIVE[item.severity]}
        role="status"
        onLayout={(e) => {
          toastHeight.value = e.nativeEvent.layout.height
        }}
        className={cn(
          'flex-row items-center gap-3 rounded-md px-4 py-3 shadow-lg shadow-black/10',
          bg,
          Platform.select({ web: 'animate-slide-in-from-top' }),
        )}
      >
        <Icon as={SeverityIcon} size="sm" className={cn('shrink-0', fg)} />
        <Text size="sm" className={cn('min-w-0 flex-1', fg)}>
          {item.message}
        </Text>
        {item.action != null ? (
          <Pressable
            accessibilityRole="button"
            aria-label={item.action.label}
            // Acting on the toast is its end-of-life signal: fire, then dismiss.
            onPress={() => {
              item.action?.onPress()
              dismiss()
            }}
            hitSlop={8}
            className={cn('shrink-0 rounded-md px-2 py-1', buttonFocus)}
          >
            <Text size="sm" className={cn('font-medium', fg)}>
              {item.action.label}
            </Text>
          </Pressable>
        ) : null}
        <Pressable
          accessibilityRole="button"
          aria-label={t('toast.dismiss')}
          onPress={dismiss}
          hitSlop={8}
          className={cn('shrink-0 rounded-full p-1', buttonFocus)}
        >
          <Icon as={X} size="sm" className={fg} />
        </Pressable>
      </View>
    </NativeOnlyAnimatedView>
  )

  return Platform.OS === 'web' ? (
    inner
  ) : (
    <GestureDetector gesture={panGesture}>{inner}</GestureDetector>
  )
}

/**
 * Mount once at the app root. Subscribes to the toast store and
 * renders the visible queue, top-center, above all surfaces.
 */
export function Toaster() {
  const insets = useSafeAreaInsets()
  const [items, setItems] = useState<ToastItem[]>([])
  useEffect(() => toastStore.subscribe(setItems), [])

  if (items.length === 0) return null

  return (
    <View
      // top-4 alone sits under the status bar / notch on device; pad past the inset.
      style={[{ paddingTop: insets.top }, POINTER_EVENTS_BOX_NONE]}
      className={cn(
        'absolute left-0 right-0 top-4 z-[100] mx-4 items-center gap-2',
        Platform.select({ web: 'fixed' }),
      )}
    >
      <View style={POINTER_EVENTS_BOX_NONE} className="w-full max-w-[400px] gap-2">
        {items.toReversed().map((item) => (
          <Toast key={item.id} item={item} />
        ))}
      </View>
    </View>
  )
}

export { Toast }
export type { ToastProps }
