import {
  createContext,
  useCallback,
  useContext,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactElement,
  type RefObject,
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

/** A provider's current hold on <html>, kept past its unmount so a child can skip over it. */
type HtmlClaim = {
  parent: RefObject<HtmlClaim> | null
  mounted: boolean
  themeId: string | null
  dark: boolean
  inline: ReadonlyMap<string, string>
}

const HtmlClaimContext = createContext<RefObject<HtmlClaim> | null>(null)

// A whole-tree unmount runs the outer provider's cleanups first, so a child hands <html> back to
// the nearest provider still mounted, not to a parent that has already gone.
function nearestMounted(claim: RefObject<HtmlClaim> | null): HtmlClaim | null {
  let current = claim?.current ?? null
  while (current !== null && !current.mounted) current = current.parent?.current ?? null
  return current
}

export function ThemeProvider({
  children,
  themeId,
  initialThemeId,
  accentOverride,
}: ThemeProviderProps): ReactElement {
  const parentClaim = useContext(HtmlClaimContext)
  // A parent's change rewrites what both wrote on <html>, so each provider writes its own again.
  const parentTheme = useContext(ThemeContext)?.theme
  const claimRef = useRef<HtmlClaim>({
    parent: parentClaim,
    mounted: true,
    themeId: null,
    dark: false,
    inline: new Map(),
  })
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
  useLayoutEffect(() => {
    const claim = claimRef.current
    claim.mounted = true
    return () => {
      claim.mounted = false
    }
  }, [])
  // Single writer of data-theme + .dark on <html>, independent of any useTheme consumer, so every
  // screen gets the active theme not the :root fallback. A layout effect: first paint carries it.
  useLayoutEffect(() => {
    const claim = claimRef.current
    claim.themeId = theme.id
    claim.dark = theme.mode === 'dark'
    if (typeof document === 'undefined') return
    const root = document.documentElement
    root.setAttribute('data-theme', theme.id)
    root.classList.toggle('dark', theme.mode === 'dark')
    return () => {
      const heir = nearestMounted(claim.parent)
      if (heir === null || heir.themeId === null) root.removeAttribute('data-theme')
      else root.setAttribute('data-theme', heir.themeId)
      root.classList.toggle('dark', heir?.dark === true)
    }
  }, [theme.id, theme.mode, parentTheme?.id, parentTheme?.mode])
  // Takes back only what it wrote, so a nested provider with no override never strips the root's.
  useLayoutEffect(() => {
    const claim = claimRef.current
    const written = inlineProperties(theme, registryTheme)
    claim.inline = written
    if (typeof document === 'undefined' || written.size === 0) return
    const { style } = document.documentElement
    for (const [name, cssValue] of written) style.setProperty(name, cssValue)
    return () => {
      const restored = nearestMounted(claim.parent)?.inline ?? new Map<string, string>()
      for (const name of written.keys()) {
        const cssValue = restored.get(name)
        if (cssValue === undefined) style.removeProperty(name)
        else style.setProperty(name, cssValue)
      }
    }
  }, [theme, registryTheme, parentTheme])
  return (
    <HtmlClaimContext.Provider value={claimRef}>
      <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>
    </HtmlClaimContext.Provider>
  )
}
