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
import { resolveThemeWithAccent } from '../core/derive-accent'
import { themes as registryThemes } from '../core/registry'
import type { Theme, ThemeColorSlots } from '../types'

const ACCENT_PROPERTIES = [
  '--accent',
  '--accent-hover',
  '--accent-fg',
  '--focus-ring',
  '--selection-bg',
] as const satisfies readonly (keyof ThemeColorSlots)[]
const LANDED_TINT_SHARE = '--landed-tint-share'

function overrideProperties(theme: Theme): [string, string][] {
  const properties = ACCENT_PROPERTIES.map((name): [string, string] => [name, theme.colors[name]])
  if (theme.mode === 'dark') {
    properties.push([LANDED_TINT_SHARE, `${Math.round(theme.landedTintShare * 100)}%`])
  }
  return properties
}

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
  // Removes only what it wrote, so a nested provider with no override never strips the root's.
  useLayoutEffect(() => {
    if (typeof document === 'undefined') return
    if (theme === registryTheme) return
    const { style } = document.documentElement
    const written = overrideProperties(theme)
    for (const [name, cssValue] of written) style.setProperty(name, cssValue)
    return () => {
      for (const [name] of written) style.removeProperty(name)
    }
  }, [theme, registryTheme])
  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>
}
