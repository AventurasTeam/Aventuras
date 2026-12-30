// @vitest-environment jsdom
import { act, cleanup, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { Tier } from '@/hooks/use-tier'

import { useComposerYield } from './use-composer-yield'

const keyboard = vi.hoisted(() => ({ shown: false }))
// The real hook hears nothing on web, which this project renders as.
vi.mock('@/hooks/use-keyboard-shown', () => ({ useKeyboardShown: () => keyboard.shown }))

function mount(tier: Tier = 'phone') {
  const hook = renderHook((props: { tier: Tier }) => useComposerYield(props.tier), {
    initialProps: { tier },
  })
  return {
    yields: () => hook.result.current.composerYields,
    setKeyboard: (shown: boolean) => {
      keyboard.shown = shown
      hook.rerender({ tier })
    },
    setTier: (next: Tier) => hook.rerender({ tier: next }),
    focusEditor: (focused: boolean) =>
      act(async () => hook.result.current.reportEditorFocus(focused)),
    takeRoomBack: () => act(() => hook.result.current.takeRoomBack()),
  }
}

beforeEach(() => {
  keyboard.shown = false
})

afterEach(cleanup)

describe('useComposerYield', () => {
  it("yields while the keyboard is up for an entry's editor, and takes the room back with it", async () => {
    const h = mount()
    expect(h.yields()).toBe(false)

    await h.focusEditor(true)
    expect(h.yields()).toBe(false)

    h.setKeyboard(true)
    expect(h.yields()).toBe(true)

    h.setKeyboard(false)
    expect(h.yields()).toBe(false)

    h.setKeyboard(true)
    expect(h.yields()).toBe(true)
  })

  it("stays for a keyboard no entry's editor holds", async () => {
    const h = mount()
    await h.focusEditor(true)
    await h.focusEditor(false)
    h.setKeyboard(true)
    expect(h.yields()).toBe(false)
  })

  // Save and Cancel take the editor away under a keyboard still on its way down.
  it('waits for the keyboard to go once the editor has lost focus', async () => {
    const h = mount()
    await h.focusEditor(true)
    h.setKeyboard(true)
    await h.focusEditor(false)
    expect(h.yields()).toBe(true)

    h.setKeyboard(false)
    expect(h.yields()).toBe(false)

    h.setKeyboard(true)
    expect(h.yields()).toBe(false)
  })

  it('takes the room back at once when asked, with the keyboard still up', async () => {
    const h = mount()
    await h.focusEditor(true)
    h.setKeyboard(true)
    await h.takeRoomBack()
    expect(h.yields()).toBe(false)
  })

  it('yields when the editor takes over a keyboard already up', async () => {
    const h = mount()
    h.setKeyboard(true)
    await h.focusEditor(true)
    expect(h.yields()).toBe(true)
  })

  it('yields on the phone tier alone', async () => {
    const h = mount('tablet')
    await h.focusEditor(true)
    h.setKeyboard(true)
    expect(h.yields()).toBe(false)

    h.setTier('phone')
    expect(h.yields()).toBe(true)

    h.setTier('desktop')
    expect(h.yields()).toBe(false)
  })
})
