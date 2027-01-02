import { Fragment } from 'react'
import { Platform, Pressable, View } from 'react-native'

import { TruncatedText } from '@/components/compounds/truncated-text'
import { Text } from '@/components/ui/text'
import { useTier } from '@/hooks/use-tier'
import { webEnterProps } from '@/lib/keyboard'
import { cn } from '@/lib/utils'

type BreadcrumbSegment = {
  key: string
  label: string
  /**
   * Parent segments navigate; the last segment ignores this (principles.md →
   * Breadcrumb tappability).
   */
  onPress?: () => void
}

type BreadcrumbProps = {
  segments: readonly BreadcrumbSegment[]
  className?: string
  testID?: string
  size?: 'sm' | 'base'
}

// One box for every segment keeps the bar's height when the current one becomes a link;
// phone adds the 44px touch floor as visible size (hitSlop can't pass the parent on Android).
const SEGMENT_BOX = 'py-2'
const PHONE_SEGMENT_BOX = 'min-h-touch justify-center'

type ParentSegmentProps = { segment: BreadcrumbSegment; size: 'sm' | 'base'; box: string }

function ParentSegment({ segment, size, box }: ParentSegmentProps) {
  const interactive = segment.onPress != null
  const label = (
    <Text
      numberOfLines={1}
      size={size}
      className={cn(
        'shrink text-fg-muted',
        interactive && Platform.select({ web: 'hover:text-fg-primary hover:underline' }),
      )}
    >
      {segment.label}
    </Text>
  )
  if (!interactive) return <View className={cn('min-w-0 shrink', box)}>{label}</View>
  return (
    <Pressable
      accessibilityRole="link"
      onPress={segment.onPress}
      {...webEnterProps(segment.onPress)}
      className={cn(
        'min-w-0 shrink',
        Platform.select({
          web: 'cursor-pointer outline-none focus-visible:rounded-sm focus-visible:ring-2 focus-visible:ring-focus-ring',
        }),
        box,
        'active:opacity-70',
      )}
    >
      {label}
    </Pressable>
  )
}

function Separator({ size }: { size: 'sm' | 'base' }) {
  return (
    <View aria-hidden>
      <Text variant="muted" size={size}>
        /
      </Text>
    </View>
  )
}

export function Breadcrumb({ segments, className, testID, size = 'base' }: BreadcrumbProps) {
  const isPhone = useTier() === 'phone'
  const segmentBox = cn(SEGMENT_BOX, isPhone && PHONE_SEGMENT_BOX)
  const current = segments.at(-1)
  const [first, ...between] = segments.slice(0, -1)
  // Grows to fill its row so the current segment's 70% cap measures the row, not the trail's text.
  return (
    <View
      className={cn('min-w-0 shrink grow flex-row items-center gap-1', className)}
      testID={testID}
    >
      {first != null ? (
        <>
          <View className="min-w-0 shrink flex-row items-center">
            <ParentSegment key={first.key} segment={first} size={size} box={segmentBox} />
            {between.length > 0 ? (
              // Nested, not weighted: with two shrink weights Yoga lets the title and this clamp in
              // its one pass, and then shrinks neither.
              <View className="max-w-full shrink-0 flex-row items-center gap-1 pl-1">
                {between.map((segment) => (
                  <Fragment key={segment.key}>
                    <Separator size={size} />
                    <ParentSegment segment={segment} size={size} box={segmentBox} />
                  </Fragment>
                ))}
              </View>
            ) : null}
          </View>
          <Separator size={size} />
        </>
      ) : null}
      {current != null ? (
        <TruncatedText
          size={size}
          className="font-semibold text-fg-primary"
          containerClassName={cn('max-w-[70%] shrink-0', segmentBox)}
        >
          {current.label}
        </TruncatedText>
      ) : null}
    </View>
  )
}

export type { BreadcrumbProps, BreadcrumbSegment }
