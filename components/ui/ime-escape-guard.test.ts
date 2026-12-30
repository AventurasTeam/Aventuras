// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import { registerImeEscapeGuard } from './ime-escape-guard'

// Hears a press where Radix's layers do, on the document's way down, and closes as they do.
const heard: boolean[] = []
const layer = (event: KeyboardEvent) => {
  heard.push(event.defaultPrevented)
}

function press(init: KeyboardEventInit): void {
  const field = document.body.appendChild(document.createElement('input'))
  field.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init }))
}

describe('registerImeEscapeGuard', () => {
  let unregister: () => void

  beforeEach(() => {
    // Ahead of the guard: a layer open before it must not hear the press first either.
    document.addEventListener('keydown', layer, true)
    unregister = registerImeEscapeGuard()
  })

  afterEach(() => {
    unregister()
    document.removeEventListener('keydown', layer, true)
    document.body.replaceChildren()
    heard.length = 0
  })

  it.each([
    ['an Escape inside a composition', { key: 'Escape', isComposing: true }, true],
    ['an Escape with an IME’s key code', { key: 'Escape', keyCode: 229 }, true],
    ['a plain Escape', { key: 'Escape' }, false],
    ['another key of a composition', { key: 'Enter', isComposing: true }, false],
  ])('shows a layer %s as handled or not', (_, init, handled) => {
    press(init)
    expect(heard).toEqual([handled])
  })

  it('stops once unregistered', () => {
    unregister()
    press({ key: 'Escape', isComposing: true })
    expect(heard).toEqual([false])
  })
})
