import { useState } from 'react'
import type { GestureResponderEvent, LayoutChangeEvent } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'

import { useKeyboardHeight } from '@/hooks/use-keyboard-height'
import { dismissKeyboard } from '@/lib/keyboard'

// The dp the route leaves the reader's WebView, and half of one for rounding. A composer whose
// field gives way fills the rest exactly.
const READER_FLOOR_PX = 1.5

const heightOf = (event: LayoutChangeEvent) => event.nativeEvent.layout.height

/**
 * The suggestion strip's fold: the user's own, and one for the room. Where the open strip and the
 * composer don't both fit over the soft keyboard, the strip folds to its heading while the composer
 * has that keyboard, and opens as it goes. Neither happens under a finger on the strip, which would
 * lose its tap. Opening it over the keyboard holds until the keyboard goes.
 */
export function useStripFold() {
  const { bottom } = useSafeAreaInsets()
  const keyboardPx = useKeyboardHeight()
  const [columnPx, setColumnPx] = useState(0)
  const [openStripPx, setOpenStripPx] = useState(0)
  const [composerPx, setComposerPx] = useState(0)
  const [composerFocused, setComposerFocused] = useState(false)
  const [touched, setTouched] = useState(false)
  const [userFolded, setUserFolded] = useState(false)
  const [roomFolded, setRoomFolded] = useState(false)
  const [reopened, setReopened] = useState(false)

  // As KeyboardInsetColumn pads: the keyboard's height less the bottom inset the shell pads.
  const roomPx = columnPx - Math.max(0, keyboardPx - bottom)
  const short = openStripPx + composerPx > roomPx - READER_FLOOR_PX
  const folds = keyboardPx > 0 && (roomFolded || (composerFocused && short))
  if (!touched && folds !== roomFolded) setRoomFolded(folds)
  if (!touched && keyboardPx === 0 && reopened) setReopened(false)

  const collapsed = userFolded || (roomFolded && !reopened)
  return {
    collapsed,
    toggleCollapsed: () => {
      setUserFolded(!collapsed)
      if (collapsed) setReopened(true)
    },
    onComposerFocus: () => setComposerFocused(true),
    onComposerBlur: () => setComposerFocused(false),
    // Measured outside the column's keyboard padding. Hidden, a view measures 0.
    columnHost: {
      onLayout: (event: LayoutChangeEvent) => setColumnPx(heightOf(event)),
      // A refresh or a strip going takes the view a finger rests on, and the lift goes with it.
      onTouchStartCapture: (event: GestureResponderEvent) => {
        if (event.nativeEvent.touches.length === 1) setTouched(false)
      },
    },
    /** Starts a refresh from the strip's heading. Folded for the room, it opens to show the run. */
    refreshInSight: (start: () => void) => {
      start()
      if (collapsed && !userFolded) void dismissKeyboard()
    },
    onComposerLayout: (event: LayoutChangeEvent) => {
      if (heightOf(event) > 0) setComposerPx(heightOf(event))
    },
    stripHost: {
      onLayout: (event: LayoutChangeEvent) => {
        if (!collapsed && heightOf(event) > 0) setOpenStripPx(heightOf(event))
      },
      onTouchStart: () => setTouched(true),
      onTouchEnd: () => setTouched(false),
      onTouchCancel: () => setTouched(false),
    },
  }
}
