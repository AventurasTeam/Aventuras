// @vitest-environment jsdom
import { cleanup, render } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { ReaderSurfaceProps } from '@/components/reader/reader-document-types'
import type { ReaderFontScale } from '@/lib/db'
import type { DensityValue } from '@/lib/density'
import { __addTestUiLanguage, __resetUiLanguages } from '@/lib/i18n'

import ReaderDocument from './reader-document'

const surfaceLanguages = vi.hoisted((): string[] => [])

vi.mock('expo/dom', () => ({ useDOMImperativeHandle: () => {} }))
// The surface has its own stories; this file pins what the document applies around it.
vi.mock('@/components/reader/reader-surface', async () => {
  const { i18n } = await import('@/lib/i18n')
  return {
    ReaderSurface: () => {
      surfaceLanguages.push(i18n.language)
      return null
    },
  }
})

// Outside the mocked surface the document reads only `rows`.
const SURFACE = { rows: [] } as unknown as ReaderSurfaceProps

type Settings = {
  accentOverride: string | null
  density: DensityValue
  readerFontScale: ReaderFontScale
}

const DEFAULT_SETTINGS: Settings = {
  accentOverride: null,
  density: 'regular',
  readerFontScale: 'md',
}

function readerDocument(settings: Settings, uiLanguage = 'en') {
  return (
    <ReaderDocument
      {...SURFACE}
      {...settings}
      uiLanguage={uiLanguage}
      themeId="default-dark"
      syncNonce={0}
      onReady={async () => {}}
      onFirstPaint={async () => {}}
      onEditAnswer={async () => {}}
      ref={null}
    />
  )
}

const rootStyle = () => document.documentElement.style

beforeEach(() => {
  // The CSP effect reads it, and vitest doesn't define it.
  vi.stubGlobal('__DEV__', true)
})

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  document.body.removeAttribute('data-density')
  surfaceLanguages.length = 0
  __resetUiLanguages()
})

describe('ReaderDocument settings props', () => {
  it('applies the accent override, the density and the font scale it is handed', () => {
    render(
      readerDocument({ accentOverride: '#16a34a', density: 'comfortable', readerFontScale: 'xl' }),
    )
    expect(rootStyle().getPropertyValue('--accent')).toBe('#16a34a')
    expect(document.body.getAttribute('data-density')).toBe('comfortable')
    expect(rootStyle().getPropertyValue('--reader-font-scale')).toBe('1.4')
  })

  it('follows a later emission: a null accent clears it, density and scale move', () => {
    const { rerender } = render(
      readerDocument({ accentOverride: '#16a34a', density: 'comfortable', readerFontScale: 'xl' }),
    )
    rerender(readerDocument({ accentOverride: null, density: 'compact', readerFontScale: 'sm' }))
    expect(rootStyle().getPropertyValue('--accent')).toBe('')
    expect(document.body.getAttribute('data-density')).toBe('compact')
    expect(rootStyle().getPropertyValue('--reader-font-scale')).toBe('0.85')
  })
})

describe('ReaderDocument UI language', () => {
  it("renders the surface in the host's language from its first render", () => {
    __addTestUiLanguage('de', {})

    render(readerDocument(DEFAULT_SETTINGS, 'de'))

    expect(surfaceLanguages[0]).toBe('de')
  })
})
