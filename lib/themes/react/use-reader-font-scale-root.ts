import { useLayoutEffect } from 'react'

import type { ReaderFontScale } from '@/lib/db'

import { READER_FONT_SCALE_MULTIPLIERS } from '../core/reader-font-scale'

const PROPERTY = '--reader-font-scale'

/**
 * Writes the stored step's multiplier as `--reader-font-scale` on the document root, which reader
 * prose multiplies into its size. A no-op where there is no `document` (the native app root).
 */
export function useReaderFontScaleRoot(scale: ReaderFontScale): void {
  useLayoutEffect(() => {
    if (typeof document === 'undefined') return
    const rootStyle = document.documentElement.style
    rootStyle.setProperty(PROPERTY, String(READER_FONT_SCALE_MULTIPLIERS[scale]))
    return () => {
      rootStyle.removeProperty(PROPERTY)
    }
  }, [scale])
}
