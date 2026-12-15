import { createContext, useContext, type Context } from 'react'
import type { View } from 'react-native'

/** A settings tab's pane: brings a descendant into view at once, with no animation to wait on. */
export type SettingsPaneScroll = { scrollIntoView: (view: View) => void }

export const SettingsPaneScrollContext: Context<SettingsPaneScroll | null> =
  createContext<SettingsPaneScroll | null>(null)

/** The enclosing settings pane's scroll, or null outside a `SettingsShell` pane. */
export function useSettingsPaneScroll(): SettingsPaneScroll | null {
  return useContext(SettingsPaneScrollContext)
}
