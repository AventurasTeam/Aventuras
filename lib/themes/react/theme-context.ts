import { createContext, type ReactNode } from 'react'

import type { Theme } from '../types'

export type ThemeContextValue = {
  theme: Theme
  setTheme: (id: string) => void
  themes: readonly Theme[]
}

export const ThemeContext = createContext<ThemeContextValue | null>(null)

type ThemeSource =
  | {
      /** Followed: resolved at mount and on each change; 'system' or an id the registry lacks
       *  takes the OS scheme's theme as read then. */
      themeId: string
      initialThemeId?: never
    }
  | {
      /** Mount seed only; later changes go through setTheme. */
      initialThemeId?: string
      themeId?: never
    }

export type ThemeProviderProps = ThemeSource & {
  children: ReactNode
  /** Hex override of the accent group, honored on accentOverridable themes only; null, absent or
   *  malformed keeps the authored accent. */
  accentOverride?: string | null
}
