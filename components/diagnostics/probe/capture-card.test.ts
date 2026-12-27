import { describe, expect, it } from 'vitest'

import { contrastRatio, themes } from '@/lib/themes'

describe("a failed card's line", () => {
  it.each(themes.map((theme) => [theme.id, theme.colors] as const))(
    'reads at 4.5:1 or more on the base and the raised surface in %s',
    (_id, colors) => {
      for (const surface of ['--bg-base', '--bg-raised'] as const) {
        const ratio = contrastRatio(colors['--danger-text'], colors[surface])
        expect(ratio, surface).toBeGreaterThanOrEqual(4.5)
      }
    },
  )
})
