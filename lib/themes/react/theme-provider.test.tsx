// @vitest-environment jsdom
import { act, cleanup, render, renderHook } from '@testing-library/react'
import { useEffect, type ReactNode } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { setAppearanceThemeId } from '@/lib/actions'
import { APP_SETTINGS_DEFAULTS, APP_SETTINGS_SINGLETON_ID, appSettings } from '@/lib/db'
import { createTestDb } from '@/lib/db/__tests__/test-db'
import { appSettingsStore, rehydrateAppSettings, resetAllStores } from '@/lib/stores'

import { resolveInitialTheme } from './seed'
import { ThemeProvider } from './theme-provider'
import { useTheme } from './use-theme'
import { resolveThemeWithAccent } from '../core/derive-accent'
import { themes } from '../core/registry'
import type { Theme } from '../types'

// react-native-web's Appearance caches its media query at import, so the scheme comes from here.
const scheme = vi.hoisted(() => ({ value: 'light' as 'light' | 'dark' }))

vi.mock('react-native', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  useColorScheme: () => scheme.value,
}))

const mounted = vi.fn()

function MountProbe() {
  useEffect(() => {
    mounted()
  }, [])
  return null
}

beforeEach(() => {
  scheme.value = 'light'
  mounted.mockClear()
  document.documentElement.removeAttribute('data-theme')
  document.documentElement.classList.remove('dark')
  document.documentElement.style.cssText = ''
})

afterEach(() => {
  cleanup()
  resetAllStores()
})

const darkTheme = themes.find((t) => t.mode === 'dark')!
const lightTheme = themes.find((t) => t.mode === 'light')!
const dataTheme = () => document.documentElement.getAttribute('data-theme')

function StoreRoot({ children }: { children?: ReactNode }) {
  const themeId = appSettingsStore.useAppSettings((s) => s.appearance.themeId)
  return <ThemeProvider themeId={themeId}>{children}</ThemeProvider>
}

function SyncTheme({ themeId }: { themeId: string }) {
  const { setTheme } = useTheme()
  useEffect(() => setTheme(themeId), [setTheme, themeId])
  return null
}

function StorelessRoot({ themeId }: { themeId: string }) {
  return (
    <ThemeProvider initialThemeId={themeId}>
      <SyncTheme themeId={themeId} />
      <MountProbe />
    </ThemeProvider>
  )
}

describe('resolveInitialTheme', () => {
  it("seeds from the OS scheme for 'system'", () => {
    expect(resolveInitialTheme('system', false)).toBe(themes[0])
    expect(resolveInitialTheme('system', true).mode).toBe('dark')
  })

  it('seeds from the OS scheme when no id is given', () => {
    expect(resolveInitialTheme(undefined, false)).toBe(themes[0])
    expect(resolveInitialTheme(undefined, true).mode).toBe('dark')
  })

  it('a concrete registry id wins over the OS scheme', () => {
    expect(resolveInitialTheme(lightTheme.id, true)).toBe(lightTheme)
    expect(resolveInitialTheme(darkTheme.id, false)).toBe(darkTheme)
  })

  it('falls back to the OS scheme for an unknown id', () => {
    expect(resolveInitialTheme('no-such-theme', false)).toBe(themes[0])
    expect(resolveInitialTheme('no-such-theme', true).mode).toBe('dark')
  })
})

describe('ThemeProvider — web', () => {
  it('applies data-theme and .dark at mount with no useTheme consumer', () => {
    render(<ThemeProvider initialThemeId={darkTheme.id}>{null}</ThemeProvider>)
    expect(dataTheme()).toBe(darkTheme.id)
    expect(document.documentElement.classList.contains('dark')).toBe(true)
  })

  it('sets data-theme on documentElement to active theme id', () => {
    const { result } = renderHook(() => useTheme(), { wrapper: ThemeProvider })
    expect(dataTheme()).toBe(result.current.theme.id)
  })

  it('toggles .dark class when active theme mode is dark', () => {
    const { result } = renderHook(() => useTheme(), { wrapper: ThemeProvider })
    act(() => result.current.setTheme(darkTheme.id))
    expect(document.documentElement.classList.contains('dark')).toBe(true)
  })

  it('removes .dark class when active theme mode is light', () => {
    const { result } = renderHook(() => useTheme(), { wrapper: ThemeProvider })
    act(() => result.current.setTheme(lightTheme.id))
    expect(document.documentElement.classList.contains('dark')).toBe(false)
  })

  it('ignores an unknown id in setTheme', () => {
    const { result } = renderHook(() => useTheme(), { wrapper: ThemeProvider })
    act(() => result.current.setTheme(darkTheme.id))
    const before = result.current.theme.id
    act(() => result.current.setTheme('no-such-theme'))
    expect(result.current.theme.id).toBe(before)
  })

  it('a provider with no store still follows a changed id through setTheme', () => {
    const { rerender } = render(<StorelessRoot themeId="tokyo-night" />)
    expect(dataTheme()).toBe('tokyo-night')

    rerender(<StorelessRoot themeId="parchment" />)

    expect(dataTheme()).toBe('parchment')
    expect(mounted).toHaveBeenCalledTimes(1)
  })
})

function NestedRoot({ rootId, nested }: { rootId: string; nested: boolean }) {
  return (
    <ThemeProvider themeId={rootId}>
      {nested ? <ThemeProvider initialThemeId="default-dark">{null}</ThemeProvider> : null}
    </ThemeProvider>
  )
}

const isDark = () => document.documentElement.classList.contains('dark')

function ThreeLevelRoot({ inner }: { inner: boolean }) {
  return (
    <ThemeProvider themeId="default-light">
      {inner ? (
        <ThemeProvider initialThemeId="parchment">
          <ThemeProvider initialThemeId="default-dark">{null}</ThemeProvider>
        </ThemeProvider>
      ) : null}
    </ThemeProvider>
  )
}

describe('ThemeProvider — nested (web)', () => {
  it("shows a nested provider's theme while it is mounted and hands back the root's after", () => {
    const { rerender } = render(<NestedRoot rootId="default-light" nested={false} />)
    expect([dataTheme(), isDark()]).toEqual(['default-light', false])

    rerender(<NestedRoot rootId="default-light" nested />)
    expect([dataTheme(), isDark()]).toEqual(['default-dark', true])

    rerender(<NestedRoot rootId="default-light" nested={false} />)
    expect([dataTheme(), isDark()]).toEqual(['default-light', false])
  })

  it('hands back the root theme as it is at unmount, not as it was at mount', () => {
    const { rerender } = render(<NestedRoot rootId="default-light" nested />)
    rerender(<NestedRoot rootId="parchment" nested />)

    rerender(<NestedRoot rootId="parchment" nested={false} />)

    expect([dataTheme(), isDark()]).toEqual(['parchment', false])
  })

  it('hands back the root theme when a middle provider goes with its child', () => {
    const { rerender } = render(<ThreeLevelRoot inner={false} />)
    rerender(<ThreeLevelRoot inner />)

    rerender(<ThreeLevelRoot inner={false} />)

    expect([dataTheme(), isDark()]).toEqual(['default-light', false])
  })

  it('leaves no data-theme or .dark once the whole tree unmounts', () => {
    const { rerender, unmount } = render(<NestedRoot rootId="default-light" nested={false} />)
    rerender(<NestedRoot rootId="default-light" nested />)
    expect([dataTheme(), isDark()]).toEqual(['default-dark', true])

    unmount()

    expect([dataTheme(), isDark()]).toEqual([null, false])
  })
})

describe('ThemeProvider — following a themeId prop', () => {
  let db: Awaited<ReturnType<typeof createTestDb>>['db']
  let runInTransaction: Awaited<ReturnType<typeof createTestDb>>['runInTransaction']

  beforeEach(async () => {
    ;({ db, runInTransaction } = await createTestDb())
    await db.insert(appSettings).values({ id: APP_SETTINGS_SINGLETON_ID, ...APP_SETTINGS_DEFAULTS })
    await rehydrateAppSettings(db)
  })

  it('applies a setter-only write of the stored id, with no setTheme call and no remount', async () => {
    render(
      <StoreRoot>
        <MountProbe />
      </StoreRoot>,
    )
    expect(dataTheme()).toBe('default-light')

    await act(async () => {
      await setAppearanceThemeId('parchment', { db, runInTransaction })
    })

    expect(dataTheme()).toBe('parchment')
    expect(mounted).toHaveBeenCalledTimes(1)
  })

  it("resolves 'system' against the OS scheme read when the id changes, never on a same-id re-render", async () => {
    scheme.value = 'dark'
    await setAppearanceThemeId('parchment', { db, runInTransaction })
    const { rerender } = render(
      <StoreRoot>
        <MountProbe />
      </StoreRoot>,
    )
    expect(dataTheme()).toBe('parchment')

    await act(async () => {
      await setAppearanceThemeId('system', { db, runInTransaction })
    })
    expect(dataTheme()).toBe('default-dark')
    expect(document.documentElement.classList.contains('dark')).toBe(true)

    // The OS flips and a rehydrate leaves the id at 'system': nothing re-reads the scheme.
    scheme.value = 'light'
    await act(async () => {
      await rehydrateAppSettings(db)
    })
    rerender(
      <StoreRoot>
        <MountProbe />
      </StoreRoot>,
    )
    expect(appSettingsStore.getAppSettings().appearance.themeId).toBe('system')
    expect(dataTheme()).toBe('default-dark')

    // The next change to 'system' reads the scheme as it is then.
    await act(async () => {
      await setAppearanceThemeId('parchment', { db, runInTransaction })
    })
    await act(async () => {
      await setAppearanceThemeId('system', { db, runInTransaction })
    })
    expect(dataTheme()).toBe('default-light')
    expect(mounted).toHaveBeenCalledTimes(1)
  })
})

const OVERRIDE = '#16a34a'
const AUTHORED_DARK_ACCENT = '#2563eb'
const ACCENT_GROUP = [
  '--accent',
  '--accent-hover',
  '--accent-fg',
  '--focus-ring',
  '--selection-bg',
] as const
const SHARE = '--landed-tint-share'

const defaultDark = themes.find((t) => t.id === 'default-dark')!
const defaultLight = themes.find((t) => t.id === 'default-light')!

/** The six override properties currently inline on <html>, unset ones left out. */
function inlineAccent(): Record<string, string> {
  const { style } = document.documentElement
  return Object.fromEntries(
    [...ACCENT_GROUP, SHARE]
      .map((name) => [name, style.getPropertyValue(name)])
      .filter(([, value]) => value !== ''),
  )
}

/** What a provider must write for OVERRIDE on `theme`, per the separately tested derivation. */
function derivedInline(theme: Theme): Record<string, string> {
  const effective = resolveThemeWithAccent(theme, OVERRIDE)
  const expected: Record<string, string> = Object.fromEntries(
    ACCENT_GROUP.map((name) => [name, effective.colors[name]]),
  )
  if (effective.mode === 'dark') {
    expected[SHARE] = `${Math.round(effective.landedTintShare * 100)}%`
  }
  return expected
}

function AccentRoot({
  themeId,
  accentOverride,
  nested = false,
  nestedAccent,
}: {
  themeId: string
  accentOverride?: string | null
  nested?: boolean
  nestedAccent?: string
}) {
  return (
    <ThemeProvider themeId={themeId} accentOverride={accentOverride}>
      {nested ? (
        <ThemeProvider initialThemeId="default-dark" accentOverride={nestedAccent}>
          {null}
        </ThemeProvider>
      ) : null}
    </ThemeProvider>
  )
}

const NESTED_OVERRIDE = '#db2777'

describe('ThemeProvider — accent override (web)', () => {
  it('an override on Default Dark writes the five accent tokens and the share inline on <html>', () => {
    render(<AccentRoot themeId="default-dark" accentOverride={OVERRIDE} />)
    const inline = inlineAccent()
    expect(inline['--accent']).toBe(OVERRIDE)
    expect(inline[SHARE]).toMatch(/^\d{1,3}%$/)
    expect(inline).toEqual(derivedInline(defaultDark))
  })

  it('writes inline every color slot the derivation overrides, so web applies what native does', () => {
    render(<AccentRoot themeId="default-dark" accentOverride={OVERRIDE} />)
    const authored: Record<string, string> = defaultDark.colors
    const overridden = Object.entries(resolveThemeWithAccent(defaultDark, OVERRIDE).colors).filter(
      ([name, value]) => authored[name] !== value,
    )
    expect(overridden.map(([name]) => name)).toEqual(expect.arrayContaining([...ACCENT_GROUP]))
    const { style } = document.documentElement
    const inline = overridden.map(([name]): [string, string] => [
      name,
      style.getPropertyValue(name),
    ])
    expect(inline).toEqual(overridden)
  })

  it('an absent, null or malformed override writes nothing', () => {
    const { rerender } = render(<AccentRoot themeId="default-dark" />)
    expect(inlineAccent()).toEqual({})
    rerender(<AccentRoot themeId="default-dark" accentOverride={null} />)
    expect(inlineAccent()).toEqual({})
    rerender(<AccentRoot themeId="default-dark" accentOverride="red" />)
    expect(inlineAccent()).toEqual({})
  })

  it('clearing the override removes all six', () => {
    const { rerender } = render(<AccentRoot themeId="default-dark" accentOverride={OVERRIDE} />)
    expect(inlineAccent()).toEqual(derivedInline(defaultDark))

    rerender(<AccentRoot themeId="default-dark" accentOverride={null} />)

    expect(inlineAccent()).toEqual({})
  })

  it('switching to a theme that is not overridable removes all six', () => {
    const { rerender } = render(<AccentRoot themeId="default-dark" accentOverride={OVERRIDE} />)
    expect(inlineAccent()).toEqual(derivedInline(defaultDark))

    rerender(<AccentRoot themeId="parchment" accentOverride={OVERRIDE} />)

    expect(inlineAccent()).toEqual({})
  })

  it('unmounting removes all six', () => {
    const { unmount } = render(<AccentRoot themeId="default-dark" accentOverride={OVERRIDE} />)
    expect(inlineAccent()).toEqual(derivedInline(defaultDark))

    unmount()

    expect(inlineAccent()).toEqual({})
  })

  it('switching dark to light drops the share and rewrites the five from the light surface', () => {
    const { rerender } = render(<AccentRoot themeId="default-dark" accentOverride={OVERRIDE} />)
    expect(inlineAccent()).toEqual(derivedInline(defaultDark))

    rerender(<AccentRoot themeId="default-light" accentOverride={OVERRIDE} />)

    const light = derivedInline(defaultLight)
    expect(light).not.toHaveProperty(SHARE)
    expect(light['--selection-bg']).not.toBe(derivedInline(defaultDark)['--selection-bg'])
    expect(inlineAccent()).toEqual(light)
  })

  it("a nested provider with no override, mounted and unmounted, leaves the outer's six", () => {
    const { rerender } = render(<AccentRoot themeId="default-dark" accentOverride={OVERRIDE} />)
    const outer = derivedInline(defaultDark)
    expect(inlineAccent()).toEqual(outer)

    rerender(<AccentRoot themeId="default-dark" accentOverride={OVERRIDE} nested />)
    expect(inlineAccent()).toEqual(outer)

    rerender(<AccentRoot themeId="default-dark" accentOverride={OVERRIDE} />)
    expect(inlineAccent()).toEqual(outer)
  })

  it("a nested provider with its own override, unmounted, hands back the outer's six", () => {
    const { rerender } = render(<AccentRoot themeId="default-dark" accentOverride={OVERRIDE} />)
    const outer = derivedInline(defaultDark)

    rerender(
      <AccentRoot
        themeId="default-dark"
        accentOverride={OVERRIDE}
        nested
        nestedAccent={NESTED_OVERRIDE}
      />,
    )
    expect(inlineAccent()['--accent']).toBe(NESTED_OVERRIDE)

    rerender(<AccentRoot themeId="default-dark" accentOverride={OVERRIDE} />)
    expect(inlineAccent()).toEqual(outer)
  })

  it("keeps a nested override inline when the outer provider's override clears", () => {
    const { rerender } = render(<AccentRoot themeId="default-dark" accentOverride={OVERRIDE} />)
    rerender(
      <AccentRoot
        themeId="default-dark"
        accentOverride={OVERRIDE}
        nested
        nestedAccent={NESTED_OVERRIDE}
      />,
    )
    expect(inlineAccent()['--accent']).toBe(NESTED_OVERRIDE)

    rerender(<AccentRoot themeId="default-dark" nested nestedAccent={NESTED_OVERRIDE} />)

    expect(inlineAccent()['--accent']).toBe(NESTED_OVERRIDE)
  })

  it('a nested override over an outer provider with none leaves nothing inline once it goes', () => {
    const { rerender } = render(
      <AccentRoot themeId="default-dark" nested nestedAccent={NESTED_OVERRIDE} />,
    )
    expect(inlineAccent()['--accent']).toBe(NESTED_OVERRIDE)

    rerender(<AccentRoot themeId="default-dark" />)

    expect(inlineAccent()).toEqual({})
  })

  it('leaves nothing inline once a tree with a nested override unmounts whole', () => {
    const { rerender, unmount } = render(
      <AccentRoot themeId="default-dark" accentOverride={OVERRIDE} />,
    )
    rerender(
      <AccentRoot
        themeId="default-dark"
        accentOverride={OVERRIDE}
        nested
        nestedAccent={NESTED_OVERRIDE}
      />,
    )
    expect(inlineAccent()['--accent']).toBe(NESTED_OVERRIDE)

    unmount()

    expect(inlineAccent()).toEqual({})
  })

  it('a dormant override comes back: Default Dark → Parchment → Default Dark re-applies all six', () => {
    const { rerender } = render(<AccentRoot themeId="default-dark" accentOverride={OVERRIDE} />)
    rerender(<AccentRoot themeId="parchment" accentOverride={OVERRIDE} />)
    expect(inlineAccent()).toEqual({})

    rerender(<AccentRoot themeId="default-dark" accentOverride={OVERRIDE} />)

    expect(inlineAccent()).toEqual(derivedInline(defaultDark))
  })

  it('useTheme() gives the effective theme, stable across re-renders, while themes stays the registry', () => {
    const wrapper = ({ children }: { children: ReactNode }) => (
      <ThemeProvider themeId="default-dark" accentOverride={OVERRIDE}>
        {children}
      </ThemeProvider>
    )
    const { result, rerender } = renderHook(() => useTheme(), { wrapper })
    const effective = result.current.theme
    expect(effective.id).toBe('default-dark')
    expect(effective.colors['--accent']).toBe(OVERRIDE)
    expect(result.current.themes).toBe(themes)
    expect(result.current.themes.find((t) => t.id === 'default-dark')?.colors['--accent']).toBe(
      AUTHORED_DARK_ACCENT,
    )

    rerender()

    expect(result.current.theme).toBe(effective)
  })
})
