// @vitest-environment jsdom
import { renderHook } from '@testing-library/react'
import type { ReactNode } from 'react'
import { describe, expect, it } from 'vitest'

import { ThemeProvider, themes } from '@/lib/themes'

import { useAppSettingsSecondaryLines } from './use-tab-secondary-lines'

function underTheme(initialThemeId: string) {
  return function Wrapper({ children }: { children: ReactNode }) {
    return <ThemeProvider initialThemeId={initialThemeId}>{children}</ThemeProvider>
  }
}

describe('useAppSettingsSecondaryLines', () => {
  it("names the theme in effect for the stored 'system', never 'system'", () => {
    const { result } = renderHook(() => useAppSettingsSecondaryLines(), {
      wrapper: underTheme('system'),
    })
    const line = result.current.appearance
    expect(line).toBeDefined()
    expect(themes.map((theme) => theme.name)).toContain(line)
    expect(line?.toLowerCase()).not.toContain('system')
  })

  it('names a stored theme by its name, not its id', () => {
    const { result } = renderHook(() => useAppSettingsSecondaryLines(), {
      wrapper: underTheme('catppuccin-mocha'),
    })
    expect(result.current.appearance).toBe('Catppuccin Mocha')
  })

  it('gives Appearance alone a line', () => {
    const { result } = renderHook(() => useAppSettingsSecondaryLines(), {
      wrapper: underTheme('parchment'),
    })
    expect(Object.keys(result.current)).toEqual(['appearance'])
  })
})
