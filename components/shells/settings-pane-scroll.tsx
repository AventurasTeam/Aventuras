import { createContext, useContext, type Context } from 'react'
import type { View } from 'react-native'

/** A settings tab's pane: brings a descendant into view at once, with no animation to wait on. */
export type SettingsPaneScroll = { scrollIntoView: (view: View) => void }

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
