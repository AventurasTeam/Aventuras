import { describe, expect, it, vi } from 'vitest'

import { reportBootFailure } from './boot-failure'

const STRINGS = { bootFailureTitle: 'T:bootFailureTitle' }

describe('reportBootFailure', () => {
  it('shows the error under the passed title, then exits non-zero so a relaunch is not refused', () => {
    const order: string[] = []
    const showErrorBox = vi.fn(() => order.push('dialog'))
    const exit = vi.fn(() => order.push('exit'))

    reportBootFailure(new Error('unable to open database file'), STRINGS, { showErrorBox, exit })

    expect(showErrorBox).toHaveBeenCalledWith(
      'T:bootFailureTitle',
      expect.stringContaining('unable to open database file'),
    )
    expect(exit).toHaveBeenCalledWith(1)
    expect(order).toEqual(['dialog', 'exit'])
  })

  it('reports a rejection that is not an Error', () => {
    const showErrorBox = vi.fn()

    reportBootFailure('boom', STRINGS, { showErrorBox, exit: vi.fn() })

    expect(showErrorBox).toHaveBeenCalledWith('T:bootFailureTitle', expect.stringContaining('boom'))
  })
})
