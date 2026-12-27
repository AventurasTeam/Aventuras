import { expect, it } from 'vitest'

// Apart from deep-offered.test.ts: eslint takes both siblings for one module and would merge them.
import { DEEP_CAPTURE_OFFERED } from './deep-offered.native'

it('offers no deep capture on native', () => {
  expect(DEEP_CAPTURE_OFFERED).toBe(false)
})
