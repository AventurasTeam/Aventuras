// @vitest-environment jsdom
import { act, cleanup, render } from '@testing-library/react'
import { useRef, type RefObject } from 'react'
import type { View } from 'react-native'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { reclaimLostFocus, useReclaimLostFocus } from './focus-hand-off'

const platform = vi.hoisted(() => ({ OS: 'web' }))
vi.mock('react-native', () => ({ Platform: platform }))

/** A region that names what it shows, over a button of its own for each control it holds. */
function Screen({ shown, controls }: { shown: string; controls: readonly string[] }) {
  const region = useRef<HTMLDivElement>(null)
  useReclaimLostFocus(region as unknown as RefObject<View | null>, shown)
  return (
    <>
      <button>outside</button>
      <div ref={region} data-testid="region">
        {controls.map((name) => (
          <button key={name} disabled={name.startsWith('held')}>
            {name.replace('held ', '')}
          </button>
        ))}
      </div>
    </>
  )
}

const frame = () =>
  act(() => new Promise<void>((resolve) => requestAnimationFrame(() => resolve())))

function show(shown: string, ...controls: string[]) {
  const { rerender, getByText, getByTestId } = render(<Screen shown={shown} controls={controls} />)
  return {
    region: getByTestId('region'),
    focus: (name: string) => act(() => getByText(name).focus()),
    button: (name: string) => getByText(name),
    change: async (next: string, ...left: string[]) => {
      rerender(<Screen shown={next} controls={left} />)
      await frame()
    },
  }
}

beforeEach(() => {
  platform.OS = 'web'
})
afterEach(cleanup)

describe('useReclaimLostFocus', () => {
  it('takes the focus of a control that goes with what was shown', async () => {
    const { region, focus, change } = show('list', 'open')
    const focused = vi.spyOn(region, 'focus')
    focus('open')
    await change('capture', 'done')
    expect(document.activeElement).toBe(region)
    // One taller than the view would scroll it.
    expect(focused).toHaveBeenCalledExactlyOnceWith({ preventScroll: true })
  })

  // Chromium drops the focus of a control as it disables; jsdom leaves it there.
  it('takes it from a control that disables', async () => {
    const { region, focus, change } = show('some', 'clear')
    focus('clear')
    await change('none', 'held clear')
    expect(document.activeElement).toBe(region)
  })

  it('leaves it with a control that stays, in the region or outside it', async () => {
    const { button, focus, change } = show('list', 'open', 'sort')
    focus('sort')
    await change('capture', 'sort')
    expect(document.activeElement).toBe(button('sort'))
    focus('outside')
    await change('list', 'open')
    expect(document.activeElement).toBe(button('outside'))
  })

  it('leaves the page as it is when nothing in it had the focus, or a control that stays let it go', async () => {
    const { button, focus, change } = show('list', 'open', 'sort')
    await change('capture', 'sort')
    expect(document.activeElement).toBe(document.body)
    focus('sort')
    act(() => button('sort').blur())
    await change('list', 'sort')
    expect(document.activeElement).toBe(document.body)
  })

  it('takes nothing while what it shows stays the same', async () => {
    const { focus, change } = show('list', 'first', 'second')
    focus('first')
    await change('list', 'second')
    expect(document.activeElement).toBe(document.body)
  })

  it('gives way to what the change itself focuses within the frame', async () => {
    const { region, button, focus, change } = show('list', 'open')
    const taken = vi.fn()
    region.addEventListener('focus', taken)
    focus('open')
    const changing = change('capture', 'done')
    act(() => button('done').focus())
    await changing
    expect(document.activeElement).toBe(button('done'))
    expect(taken).not.toHaveBeenCalled()
  })

  // One that stays focusable takes the focus of a click beside its controls.
  it('is focusable only while it holds the focus', async () => {
    const { region, focus, change } = show('list', 'open')
    expect(region.hasAttribute('tabindex')).toBe(false)
    focus('open')
    await change('capture', 'done')
    expect(region.getAttribute('tabindex')).toBe('-1')
    focus('done')
    expect(region.hasAttribute('tabindex')).toBe(false)
  })

  // Still focusable, it would keep the focus through the press, and Page Down would scroll nothing.
  it('stays out of the way when the browser refuses it the focus, as a hidden region', async () => {
    const { focus, change, region } = show('list', 'open')
    focus('open')
    const refuse = vi.spyOn(HTMLElement.prototype, 'focus').mockImplementation(() => {})
    await change('capture')
    refuse.mockRestore()
    expect(document.activeElement).toBe(document.body)
    expect(region.hasAttribute('tabindex')).toBe(false)
  })

  it('lets go at a press inside it', async () => {
    const { region, button, focus, change } = show('list', 'open')
    focus('open')
    await change('capture', 'done')
    act(() => void button('done').dispatchEvent(new Event('pointerdown', { bubbles: true })))
    expect(region.hasAttribute('tabindex')).toBe(false)
  })

  it("keeps it through the window's own blur", async () => {
    const { region, focus, change } = show('list', 'open')
    focus('open')
    await change('capture', 'done')
    region.dispatchEvent(new FocusEvent('blur'))
    expect(region.getAttribute('tabindex')).toBe('-1')
    expect(document.activeElement).toBe(region)
  })

  it('does nothing on native', async () => {
    platform.OS = 'android'
    const { focus, change } = show('list', 'open')
    focus('open')
    await change('capture', 'done')
    expect(document.activeElement).toBe(document.body)
  })
})

describe('reclaimLostFocus', () => {
  function showCard() {
    const { getByTestId, getByText } = render(
      <>
        <button>outside</button>
        <div data-testid="card" />
      </>,
    )
    const card = getByTestId('card')
    return { card, outside: getByText('outside'), reclaim: () => reclaim(card) }
  }
  const reclaim = (card: HTMLElement) => act(() => reclaimLostFocus(card as unknown as View))

  it('lends the card the focus the page has lost, until a press inside it', () => {
    const { card, reclaim } = showCard()
    reclaim()
    expect(document.activeElement).toBe(card)
    card.dispatchEvent(new Event('pointerdown', { bubbles: true }))
    expect(card.hasAttribute('tabindex')).toBe(false)
  })

  it('leaves a control that has the focus with it', () => {
    const { outside, reclaim } = showCard()
    act(() => outside.focus())
    reclaim()
    expect(document.activeElement).toBe(outside)
  })

  it('does nothing on native', () => {
    platform.OS = 'android'
    const { card, reclaim } = showCard()
    const focused = vi.spyOn(card, 'focus')
    reclaim()
    expect(focused).not.toHaveBeenCalled()
  })
})
