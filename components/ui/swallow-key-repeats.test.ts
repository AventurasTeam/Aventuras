// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'

import { swallowKeyRepeats } from './swallow-key-repeats'

const pressed = vi.fn()
const key = (type: 'keydown' | 'keyup', name = 'Enter') =>
  document.body.dispatchEvent(new KeyboardEvent(type, { key: name, bubbles: true }))

document.body.addEventListener('keydown', (event) => pressed(event.key))

describe('swallowKeyRepeats', () => {
  afterEach(() => {
    key('keyup')
    pressed.mockClear()
  })

  it("drops a held key's repeats up to its release, and no other key", () => {
    key('keydown')
    swallowKeyRepeats('Enter')
    key('keydown')
    key('keydown', 'a')
    key('keydown')
    key('keyup')
    key('keydown')

    expect(pressed.mock.calls.flat()).toEqual(['Enter', 'a', 'Enter'])
  })

  // An Enter that waits for its field's text (`useHeldSubmit`) can be up again once it runs.
  it('leaves the next press alone when the key is up already', () => {
    key('keydown')
    key('keyup')
    swallowKeyRepeats('Enter')
    key('keydown')

    expect(pressed.mock.calls.flat()).toEqual(['Enter', 'Enter'])
  })

  // The window misses a release that comes while it has no focus.
  it.each<[string, () => void]>([
    [
      'before the call',
      () => {
        window.dispatchEvent(new Event('blur'))
        swallowKeyRepeats('Enter')
      },
    ],
    [
      'after it',
      () => {
        swallowKeyRepeats('Enter')
        window.dispatchEvent(new Event('blur'))
      },
    ],
  ])('takes a key for up once the window has lost focus %s', (_when, act) => {
    key('keydown')
    act()
    key('keydown')

    expect(pressed.mock.calls.flat()).toEqual(['Enter', 'Enter'])
  })
})
