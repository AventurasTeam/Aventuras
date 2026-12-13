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
import { themes } from '../core/registry'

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
