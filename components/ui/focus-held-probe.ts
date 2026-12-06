import { expect } from 'storybook/test'

/**
 * Checks `element` keeps focus for `ms`, on every frame rather than once after a sleep: a late
 * steal must fail, not slip past the check.
 */
export async function expectFocusHeld(element: HTMLElement, ms: number): Promise<void> {
  const until = performance.now() + ms
  while (performance.now() < until) {
    expect(document.activeElement).toBe(element)
    await new Promise((resolve) => requestAnimationFrame(resolve))
  }
}
