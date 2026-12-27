import { describe, expect, it } from 'vitest'

import { contrastRatio, themes } from '@/lib/themes'

describe.each([
  ["a failed card's line", '--danger-text'],
  ['the deep mark', '--info-text'],
] as const)('%s', (_part, text) => {
  it.each(themes.map((theme) => [theme.id, theme.colors] as const))(
    'reads at 4.5:1 or more on the base and the raised surface in %s',
    (_id, colors) => {
      for (const surface of ['--bg-base', '--bg-raised'] as const) {
        const ratio = contrastRatio(colors[text], colors[surface])
        expect(ratio, surface).toBeGreaterThanOrEqual(4.5)
      }
    },
  )
})
