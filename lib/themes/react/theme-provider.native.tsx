import { vars } from 'nativewind'
import { useCallback, useMemo, useState, type ReactElement, type ReactNode } from 'react'
import { View, useColorScheme } from 'react-native'

import { resolveInitialTheme } from './seed'
import { ThemeContext, type ThemeContextValue } from './theme-context'
import { resolveThemeWithAccent } from '../core/derive-accent'
import { themes as registryThemes } from '../core/registry'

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
  /** Hex override of the accent group, honored on accentOverridable themes only; null or absent
   *  keeps the authored accent. */
  accentOverride?: string | null
}

export function ThemeProvider({
  children,
  themeId,
  initialThemeId,
  accentOverride,
}: ThemeProviderProps): ReactElement {
  const prefersDark = useColorScheme() === 'dark'
  const [activeId, setActiveId] = useState(
    () => resolveInitialTheme(themeId ?? initialThemeId, prefersDark).id,
  )
  // Re-resolved during render on an id change only: a re-render under a stored 'system' must not
  // re-read the OS scheme.
  const [followedId, setFollowedId] = useState(themeId)
  if (themeId !== undefined && themeId !== followedId) {
    setFollowedId(themeId)
    setActiveId(resolveInitialTheme(themeId, prefersDark).id)
  }
  const setTheme = useCallback((id: string) => {
    if (registryThemes.some((t) => t.id === id)) setActiveId(id)
  }, [])
  const registryTheme = registryThemes.find((t) => t.id === activeId) ?? registryThemes[0]
  const theme = useMemo(
    () => resolveThemeWithAccent(registryTheme, accentOverride),
    [registryTheme, accentOverride],
  )
  // --landed-tint-share is CSS-only: it matters inside the WebView documents, never to native views.
  const themeVars = useMemo(() => vars({ ...theme.colors, ...(theme.fonts ?? {}) }), [theme])
  const value = useMemo<ThemeContextValue>(
    () => ({ theme, setTheme, themes: registryThemes }),
    [theme, setTheme],
  )
  return (
    <ThemeContext.Provider value={value}>
      <View className="flex-1" style={themeVars}>
        {children}
      </View>
    </ThemeContext.Provider>
  )
}
