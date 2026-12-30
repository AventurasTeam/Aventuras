import * as PopoverPrimitive from '@rn-primitives/popover'
import { useMemo, type ComponentProps } from 'react'
import { Platform } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'

import { cn } from '@/lib/utils'

/** The room an open popover leaves to the window's edges. */
export const POPOVER_EDGE_GAP_PX = 8

/** Between a trigger and its popover. */
export const TRIGGER_GAP_PX = 4

// The larger of the rooms under and over the trigger. Radix gives only the room on the side the
// content stands on: capped to that, content that shrank to the small side would never leave it.
// The fallbacks hold until Radix has placed the content.
const PLACED_SIDE_ROOM = 'var(--radix-popover-content-available-height, 100vh)'
const OTHER_SIDE_ROOM = `100vh - var(--radix-popover-trigger-height, 0px) - ${2 * TRIGGER_GAP_PX}px - ${PLACED_SIDE_ROOM}`

/** Web: the tallest an open popover can stand, as a CSS length to cap its content by. */
export const POPOVER_WEB_ROOM = `calc(max(${PLACED_SIDE_ROOM}, ${OTHER_SIDE_ROOM}) - ${POPOVER_EDGE_GAP_PX}px)`

// Radix stops its content flush with the window, and rn-primitives forwards no `collisionPadding`:
// the box inside that content carries the room as a margin of `POPOVER_EDGE_GAP_PX`. None faces
// the trigger, or the box would stand off it. global.css gives a press on the margin to the page.
const WEB_EDGE_MARGIN =
  'mx-2 max-w-[calc(100vw-16px)] [[data-side=bottom]>&]:mb-2 [[data-side=top]>&]:mt-2'

// Radix's content, not this box, takes the focus. It is the margin wider: global.css drops its outline.
const WEB_FOCUS_RING = '[:focus-visible>&]:ring-2 [:focus-visible>&]:ring-focus-ring'

type PopoverContentProps = ComponentProps<typeof PopoverPrimitive.Content>

/** The library's Content, kept `POPOVER_EDGE_GAP_PX` clear of the window's edges. */
export function PopoverEdgeContent({ className, alignOffset = 0, ...props }: PopoverContentProps) {
  const { left, right } = useSafeAreaInsets()
  // Native alone reads these.
  const insets = useMemo(
    () => ({
      top: 0,
      bottom: 0,
      left: left + POPOVER_EDGE_GAP_PX,
      right: right + POPOVER_EDGE_GAP_PX,
    }),
    [left, right],
  )
  return (
    <PopoverPrimitive.Content
      {...props}
      insets={insets}
      // The margin would stand between the trigger's edge and the box aligned to it.
      alignOffset={Platform.OS === 'web' ? alignOffset - POPOVER_EDGE_GAP_PX : alignOffset}
      className={cn(Platform.select({ web: [WEB_EDGE_MARGIN, WEB_FOCUS_RING] }), className)}
    />
  )
}
