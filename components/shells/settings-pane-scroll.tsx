import { createContext, useContext, useMemo, useRef, type Context, type RefObject } from 'react'
import {
  Platform,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
  type ScrollView,
  type View,
} from 'react-native'

/** A settings tab's pane, as a panel's landing uses it. */
export type SettingsPaneScroll = {
  /** Centres a descendant, unanimated; on native after an async measure, unless a touch comes first. */
  scrollIntoView: (view: View) => void
}

export const SettingsPaneScrollContext: Context<SettingsPaneScroll | null> =
  createContext<SettingsPaneScroll | null>(null)

type WindowFrame = { y: number; height: number }

/**
 * The pane offset that centres `view` in `pane`, from the pane's current `offset`; both frames in
 * window coordinates, which already hold that offset. Never below 0; the scroller clamps the end.
 */
export function centredPaneOffset(offset: number, pane: WindowFrame, view: WindowFrame): number {
  return Math.max(0, offset + view.y + view.height / 2 - (pane.y + pane.height / 2))
}

/** The enclosing settings pane's scroll, or null outside a `SettingsShell` pane. */
export function useSettingsPaneScroll(): SettingsPaneScroll | null {
  return useContext(SettingsPaneScrollContext)
}

export type SettingsPane = {
  paneScroll: SettingsPaneScroll
  /** For the pane's `ScrollView`, with the handlers below; web needs neither. */
  scrollRef: RefObject<ScrollView | null>
  onScroll: ((event: NativeSyntheticEvent<NativeScrollEvent>) => void) | undefined
  onTouchStart: (() => void) | undefined
}

/** One tab's pane: its scroll handle, and what its `ScrollView` has to report for it. */
export function useSettingsPane(): SettingsPane {
  const scrollRef = useRef<ScrollView>(null)
  const offset = useRef(0)
  const touches = useRef(0)
  const paneScroll = useMemo<SettingsPaneScroll>(
    () => ({
      scrollIntoView: (view) => {
        if (Platform.OS === 'web') {
          ;(view as unknown as Element).scrollIntoView({ block: 'center', behavior: 'instant' })
          return
        }
        const pane = scrollRef.current?.getNativeScrollRef()
        if (pane == null) return
        const touchesBefore = touches.current
        // Window coordinates hold every scroller's offset, a nested list's included.
        pane.measureInWindow((_paneX, paneY, _paneWidth, paneHeight) => {
          view.measureInWindow((_x, y, _width, height) => {
            // The user has the pane now: a scroll would take it back from under the finger.
            if (touches.current !== touchesBefore) return
            const target = centredPaneOffset(
              offset.current,
              { y: paneY, height: paneHeight },
              { y, height },
            )
            scrollRef.current?.scrollTo({ y: target, animated: false })
          })
        })
      },
    }),
    [],
  )
  const isWeb = Platform.OS === 'web'
  return {
    paneScroll,
    scrollRef,
    onScroll: isWeb
      ? undefined
      : (event) => {
          offset.current = event.nativeEvent.contentOffset.y
        },
    onTouchStart: isWeb
      ? undefined
      : () => {
          touches.current += 1
        },
  }
}
