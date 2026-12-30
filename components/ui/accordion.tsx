import * as AccordionPrimitive from '@rn-primitives/accordion'
import { ChevronDown } from 'lucide-react-native'
import { type ComponentProps, type ReactNode } from 'react'
import { Platform, Pressable, View } from 'react-native'
import Animated, {
  LayoutAnimationConfig,
  LinearTransition,
  useAnimatedStyle,
  useDerivedValue,
  withTiming,
} from 'react-native-reanimated'

import { Icon } from '@/components/ui/icon'
import { TextClassContext } from '@/components/ui/text'
import { OVERFLOW_HIDDEN, POINTER_EVENTS_NONE } from '@/constants/styles'
import { cn } from '@/lib/utils'

import { ACCORDION_TRANSITION_MS } from './accordion-timing'

function Accordion({
  children,
  ...props
}: Omit<ComponentProps<typeof AccordionPrimitive.Root>, 'asChild'>) {
  return (
    <LayoutAnimationConfig skipEntering>
      <AccordionPrimitive.Root
        {...(props as AccordionPrimitive.RootProps)}
        asChild={Platform.OS !== 'web'}
      >
        {/* Native only: on web Reanimated scales the root from its old size, and every row with it. */}
        <Animated.View
          layout={Platform.select({ native: LinearTransition.duration(ACCORDION_TRANSITION_MS) })}
        >
          {children}
        </Animated.View>
      </AccordionPrimitive.Root>
    </LayoutAnimationConfig>
  )
}

function AccordionItem({
  children,
  className,
  value,
  ...props
}: ComponentProps<typeof AccordionPrimitive.Item>) {
  return (
    <AccordionPrimitive.Item value={value} asChild={Platform.OS !== 'web'} {...props}>
      {/* The clip lives here because LinearTransition animates only this frame; children lay out
          at their final size, so expanding content would paint over the next item mid-slide. */}
      <Animated.View
        layout={Platform.select({ native: LinearTransition.duration(ACCORDION_TRANSITION_MS) })}
        style={Platform.select({ native: OVERFLOW_HIDDEN })}
      >
        {/* Styling lives on this plain View rather than on Item: `asChild` routes
            Item's className onto the Animated.View on native, where NativeWind
            registers no cssInterop and silently drops it. One owner, both
            platforms — putting classes in both places doubles the border on web. */}
        <View className={cn('native:overflow-hidden border-b border-border', className)}>
          {children}
        </View>
      </Animated.View>
    </AccordionPrimitive.Item>
  )
}

const Trigger = Platform.OS === 'web' ? View : Pressable

function AccordionTrigger({
  className,
  children,
  ...props
}: ComponentProps<typeof AccordionPrimitive.Trigger> & {
  children?: ReactNode
}) {
  const { isExpanded } = AccordionPrimitive.useItemContext()

  const progress = useDerivedValue(
    () => (isExpanded ? withTiming(1, { duration: 250 }) : withTiming(0, { duration: 200 })),
    [isExpanded],
  )
  const chevronStyle = useAnimatedStyle(
    () => ({ transform: [{ rotate: `${progress.value * 90 - 90}deg` }] }),
    [progress],
  )

  return (
    <TextClassContext.Provider value="text-left text-sm font-medium text-fg-primary">
      <AccordionPrimitive.Header>
        <AccordionPrimitive.Trigger {...props} asChild>
          <Trigger
            style={Platform.OS === 'web' && props.disabled ? POINTER_EVENTS_NONE : undefined}
            className={cn(
              'flex-row items-start justify-between gap-4 rounded-md py-row-y-lg',
              props.disabled && 'opacity-50',
              Platform.select({
                web: cn(
                  'flex flex-1 cursor-pointer outline-none transition-colors',
                  'focus-visible:ring-2 focus-visible:ring-focus-ring',
                ),
              }),
              className,
            )}
          >
            <>{children}</>
            <Animated.View style={chevronStyle}>
              <Icon
                as={ChevronDown}
                size="sm"
                className={cn(
                  'shrink-0 text-fg-muted',
                  Platform.select({ web: 'pointer-events-none' }),
                )}
              />
            </Animated.View>
          </Trigger>
        </AccordionPrimitive.Trigger>
      </AccordionPrimitive.Header>
    </TextClassContext.Provider>
  )
}

function AccordionContent({
  className,
  children,
  ...props
}: ComponentProps<typeof AccordionPrimitive.Content>) {
  const { isExpanded } = AccordionPrimitive.useItemContext()
  return (
    <TextClassContext.Provider value="text-sm text-fg-primary">
      <AccordionPrimitive.Content
        className={cn(
          'overflow-hidden',
          Platform.select({
            web: isExpanded ? 'animate-accordion-down' : 'animate-accordion-up',
          }),
        )}
        {...props}
      >
        <View className={cn('pb-row-y-lg', className)}>{children}</View>
      </AccordionPrimitive.Content>
    </TextClassContext.Provider>
  )
}

export { Accordion, AccordionContent, AccordionItem, AccordionTrigger }
