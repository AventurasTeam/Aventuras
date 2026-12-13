import {
  useCallback,
  useLayoutEffect,
  useMemo,
  useState,
  type ReactElement,
  type ReactNode,
} from 'react'
import { useColorScheme } from 'react-native'

import { resolveInitialTheme } from './seed'
import { ThemeContext, type ThemeContextValue } from './theme-context'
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

export type ThemeProviderProps = ThemeSource & { children: ReactNode }

export function ThemeProvider({
  children,
  themeId,
  initialThemeId,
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
  const theme = registryThemes.find((t) => t.id === activeId) ?? registryThemes[0]
  const value = useMemo<ThemeContextValue>(
    () => ({ theme, setTheme, themes: registryThemes }),
    [theme, setTheme],
  )
  // The provider is the single writer of data-theme + .dark on <html>; DOM
  // application must not depend on any useTheme consumer mounting, or screens
  // without one render on the :root fallback instead of the active theme.
  // A layout effect, so the first paint already carries it.
  useLayoutEffect(() => {
    if (typeof document === 'undefined') return
    document.documentElement.setAttribute('data-theme', theme.id)
    document.documentElement.classList.toggle('dark', theme.mode === 'dark')
  }, [theme.id, theme.mode])
  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>
}
