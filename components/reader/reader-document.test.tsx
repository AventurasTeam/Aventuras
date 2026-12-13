// @vitest-environment jsdom
import { cleanup, render } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { ReaderSurfaceProps } from '@/components/reader/reader-document-types'
import type { ReaderFontScale } from '@/lib/db'
import type { DensityValue } from '@/lib/density'

import ReaderDocument from './reader-document'

vi.mock('expo/dom', () => ({ useDOMImperativeHandle: () => {} }))
// The surface has its own stories; this file pins what the document applies around it.
vi.mock('@/components/reader/reader-surface', () => ({ ReaderSurface: () => null }))

// Outside the mocked surface the document reads only `rows`.
const SURFACE = { rows: [] } as unknown as ReaderSurfaceProps

type Settings = {
  accentOverride: string | null
  density: DensityValue
  readerFontScale: ReaderFontScale
}

function readerDocument(settings: Settings) {
  return (
    <ReaderDocument
      {...SURFACE}
      {...settings}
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
