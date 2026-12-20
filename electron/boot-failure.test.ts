import { describe, expect, it, vi } from 'vitest'

import { reportBootFailure } from './boot-failure'
import { en } from './strings/en'

const STRINGS = () => ({ bootFailureTitle: 'T:bootFailureTitle' })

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

  it('exits even when the dialog throws', () => {
    const exit = vi.fn()
    const showErrorBox = vi.fn(() => {
      throw new Error('dialog unavailable before app ready')
    })

    expect(() =>
      reportBootFailure(new Error('unable to open database file'), STRINGS, { showErrorBox, exit }),
    ).toThrow('dialog unavailable before app ready')
    expect(exit).toHaveBeenCalledExactlyOnceWith(1)
  })

  it('reports a null-prototype rejection, which String() cannot convert, and exits', () => {
    const showErrorBox = vi.fn()
    const exit = vi.fn()

    reportBootFailure(Object.create(null), STRINGS, { showErrorBox, exit })

    expect(showErrorBox).toHaveBeenCalledWith('T:bootFailureTitle', '[object Object]')
    expect(exit).toHaveBeenCalledExactlyOnceWith(1)
  })

  it("still shows the error under English's title and exits when the strings can't be read", () => {
    const order: string[] = []
    const showErrorBox = vi.fn(() => order.push('dialog'))
    const exit = vi.fn(() => order.push('exit'))
    const unreadable = () => {
      throw new Error('cannot read the OS languages')
    }

    reportBootFailure(new Error('unable to open database file'), unreadable, { showErrorBox, exit })

    expect(showErrorBox).toHaveBeenCalledWith(
      en.bootFailureTitle,
      expect.stringContaining('unable to open database file'),
    )
    expect(exit).toHaveBeenCalledWith(1)
    expect(order).toEqual(['dialog', 'exit'])
  })
})
