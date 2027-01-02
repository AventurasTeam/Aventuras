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
  /**
   * Calls `act` on whatever shows the user has moved on, until `signal` aborts: on native a touch
   * of the pane; on web `hearWebUser`'s input, anywhere.
   */
  onUserAct: (act: () => void, signal: AbortSignal) => void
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

/**
 * A wheel, a press or a key, from the next frame on: input queued while the screen rendered was made
 * on the screen the link left. A double click's second press and a held key's repeats belong to the
 * press that opened the link, so neither counts.
 */
export function hearWebUser(act: () => void, signal: AbortSignal): void {
  const hear = <TType extends keyof DocumentEventMap>(
    type: TType,
    heard: (event: DocumentEventMap[TType]) => void,
    capture = true,
  ) => document.addEventListener(type, heard, { capture, passive: true, signal })
  requestAnimationFrame(() => {
    if (signal.aborted) return
    hear('wheel', act)
    hear('keydown', (event) => {
      if (!event.repeat) act()
    })
    hear('mousedown', (event) => {
      if (event.detail <= 1) act()
    })
    // A finger sends no mouse press until it lifts, nor does a trigger that takes the pointer press.
    hear(
      'pointerdown',
      (event) => {
        if (event.pointerType !== 'mouse' || event.defaultPrevented) act()
      },
      false,
    )
  })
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
  const acts = useRef(new Set<() => void>())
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
      onUserAct: (act, signal) => {
        if (Platform.OS === 'web') {
          hearWebUser(act, signal)
          return
        }
        acts.current.add(act)
        signal.addEventListener('abort', () => acts.current.delete(act))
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
          for (const act of [...acts.current]) act()
        },
  }
}
