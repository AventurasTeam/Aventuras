// @vitest-environment jsdom
import { cleanup, renderHook } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'

import type { ReaderFontScale } from '@/lib/db'

import { useReaderFontScaleRoot } from './use-reader-font-scale-root'

const rootScale = () => document.documentElement.style.getPropertyValue('--reader-font-scale')

afterEach(() => {
  cleanup()
  document.documentElement.style.removeProperty('--reader-font-scale')
})

describe('useReaderFontScaleRoot', () => {
  it('writes the step multiplier on the root, follows a change, and removes it on unmount', () => {
    const { rerender, unmount } = renderHook<void, { scale: ReaderFontScale }>(
      ({ scale }) => useReaderFontScaleRoot(scale),
      { initialProps: { scale: 'xl' } },
    )
    expect(rootScale()).toBe('1.4')

    rerender({ scale: 'sm' })
    expect(rootScale()).toBe('0.85')

    unmount()
    expect(rootScale()).toBe('')
  })
})
