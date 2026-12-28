import { expect, it } from 'vitest'

import { DEEP_CAPTURE_OFFERED } from './deep-offered'

it('offers a deep capture off native', () => {
  expect(DEEP_CAPTURE_OFFERED).toBe(true)
})
