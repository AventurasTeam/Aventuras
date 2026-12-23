import { expect, it } from 'vitest'

import { NATIVE_CHANNELS } from './channels'

// A shared value would hand one channel's messages to the other's listener.
it('gives every native channel its own value', () => {
  const values: string[] = Object.values(NATIVE_CHANNELS)

  expect([...new Set(values)]).toEqual(values)
})
