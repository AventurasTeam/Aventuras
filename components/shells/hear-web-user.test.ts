// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { hearWebUser } from './settings-pane-scroll'

let landing: AbortController
let act: ReturnType<typeof vi.fn<() => void>>

beforeEach(() => {
  vi.useFakeTimers()
  landing = new AbortController()
  act = vi.fn<() => void>()
  hearWebUser(act, landing.signal)
})
afterEach(() => {
  landing.abort()
  vi.useRealTimers()
  document.body.replaceChildren()
})

const nextFrame = () => vi.advanceTimersToNextFrame()

// RN-Web's text field stops its keydowns (lessons-learned/rnweb-textinput-stops-keydown.md), so only
// a listener on the way down hears one.
const KEPT = ['keydown', 'wheel', 'mousedown']

/** Sends them from a field that lets none of `KEPT` bubble. */
function send(...events: Event[]) {
  const field = document.body.appendChild(document.createElement('input'))
  for (const type of KEPT) field.addEventListener(type, (event) => event.stopPropagation())
  for (const event of events) field.dispatchEvent(event)
}

const at = { bubbles: true, cancelable: true }
const pointerDown = (pointerType: string) => new PointerEvent('pointerdown', { ...at, pointerType })
/** A mouse's press, the `click`th of one click: the two events a browser sends for it. */
const mousePress = (click: number) => [
  pointerDown('mouse'),
  new MouseEvent('mousedown', { ...at, detail: click }),
]
const keyDown = (repeat: boolean) => new KeyboardEvent('keydown', { ...at, key: 'Enter', repeat })

describe('what a landing hears on web', () => {
  it.each([
    ['a wheel', () => [new WheelEvent('wheel', at)]],
    ['a key', () => [keyDown(false)]],
    ['a mouse press', () => mousePress(1)],
    ['a finger', () => [pointerDown('touch')]],
  ])('is %s', (_, events) => {
    nextFrame()
    send(...events())
    expect(act).toHaveBeenCalled()
  })

  // A menu's trigger opens on the pointer press and calls the mouse's off.
  it('is a mouse press a trigger takes for itself', () => {
    nextFrame()
    const trigger = document.body.appendChild(document.createElement('button'))
    trigger.addEventListener('pointerdown', (event) => event.preventDefault())
    trigger.dispatchEvent(pointerDown('mouse'))

    expect(act).toHaveBeenCalledTimes(1)
  })

  it.each([
    ['the second press of a double click', () => mousePress(2)],
    ['the repeat of a held key', () => [keyDown(true)]],
  ])('is not %s', (_, events) => {
    nextFrame()
    send(...events())
    expect(act).not.toHaveBeenCalled()
  })

  it('is nothing before the first frame, and nothing once the landing has ended', () => {
    send(...mousePress(1))
    nextFrame()
    expect(act).not.toHaveBeenCalled()

    landing.abort()
    send(...mousePress(1))
    expect(act).not.toHaveBeenCalled()
  })

  it('is nothing when the landing ends before the first frame', () => {
    landing.abort()
    nextFrame()
    send(...mousePress(1))

    expect(act).not.toHaveBeenCalled()
  })
})
