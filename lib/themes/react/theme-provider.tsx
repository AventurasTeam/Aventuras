import {
  useCallback,
  useContext,
  useLayoutEffect,
  useMemo,
  useState,
  type ReactElement,
} from 'react'
import { useColorScheme } from 'react-native'

import { resolveInitialTheme } from './seed'
import { ThemeContext, type ThemeContextValue, type ThemeProviderProps } from './theme-context'
import { ACCENT_OVERRIDE_SLOTS, resolveThemeWithAccent } from '../core/derive-accent'
import { themes as registryThemes } from '../core/registry'
import type { Theme } from '../types'

const LANDED_TINT_SHARE = '--landed-tint-share'

function overrideProperties(theme: Theme): [string, string][] {
  const properties = ACCENT_OVERRIDE_SLOTS.map((name): [string, string] => [
    name,
    theme.colors[name],
  ])
  if (theme.mode === 'dark') {
    properties.push([LANDED_TINT_SHARE, `${Math.round(theme.landedTintShare * 100)}%`])
  }
  return properties
}

/** What a provider writes inline on <html>: nothing unless its accent override took. */
function inlineProperties(theme: Theme, registryTheme: Theme | undefined): Map<string, string> {
  return new Map(theme === registryTheme ? [] : overrideProperties(theme))
}

export function ThemeProvider({
  children,
  themeId,
  initialThemeId,
  accentOverride,
}: ThemeProviderProps): ReactElement {
  // A nested provider hands <html> back to its parent's current values when it goes.
  const parent = useContext(ThemeContext)
  const parentTheme = parent?.theme
  const parentRegistryTheme = parent?.themes.find((t) => t.id === parentTheme?.id)
  const parentId = parentTheme?.id
  const parentMode = parentTheme?.mode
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
  // Single writer of data-theme + .dark on <html>, independent of any useTheme consumer, so every
  // screen gets the active theme not the :root fallback. A layout effect: first paint carries it.
  useLayoutEffect(() => {
    if (typeof document === 'undefined') return
    const root = document.documentElement
    root.setAttribute('data-theme', theme.id)
    root.classList.toggle('dark', theme.mode === 'dark')
    return () => {
      if (parentId === undefined) root.removeAttribute('data-theme')
      else root.setAttribute('data-theme', parentId)
      root.classList.toggle('dark', parentMode === 'dark')
    }
  }, [theme.id, theme.mode, parentId, parentMode])
  // Takes back only what it wrote, so a nested provider with no override never strips the root's.
  useLayoutEffect(() => {
    if (typeof document === 'undefined') return
    const written = inlineProperties(theme, registryTheme)
    if (written.size === 0) return
    const { style } = document.documentElement
    for (const [name, cssValue] of written) style.setProperty(name, cssValue)
    return () => {
      const restored =
        parentTheme === undefined ? new Map() : inlineProperties(parentTheme, parentRegistryTheme)
      for (const name of written.keys()) {
        const cssValue = restored.get(name)
        if (cssValue === undefined) style.removeProperty(name)
        else style.setProperty(name, cssValue)
      }
    }
  }, [theme, registryTheme, parentTheme, parentRegistryTheme])
  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>
}
