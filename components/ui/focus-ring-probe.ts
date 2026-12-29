import { expect, userEvent, waitFor } from 'storybook/test'

/**
 * Checks `element` draws no ring until keyboard focus, then tabs to it: the ring is the 2 px
 * --focus-ring, not the browser's outline.
 */
export const expectFocusRing = (element: HTMLElement) => expectRing(element, '')

/** As `expectFocusRing`, for a row that draws its ring inset. */
export const expectInsetFocusRing = (element: HTMLElement) => expectRing(element, ' inset')

/** A `box-shadow`'s layers, split at the commas outside a colour. */
const layersOf = (element: HTMLElement) =>
  getComputedStyle(element).boxShadow.split(/,\s*(?![^(]*\))/)

async function expectRing(element: HTMLElement, placement: '' | ' inset'): Promise<void> {
  const swatch = document.createElement('div')
  swatch.style.color = getComputedStyle(element).getPropertyValue('--focus-ring').trim()
  document.body.append(swatch)
  const ring = `${getComputedStyle(swatch).color} 0px 0px 0px 2px${placement}`
  swatch.remove()

  expect(element).not.toHaveFocus()
  expect(layersOf(element)).not.toContain(ring)

  await userEvent.tab()
  await waitFor(() => expect(element).toHaveFocus())
  const style = getComputedStyle(element)
  // Tailwind's outline-none is a transparent outline, kept for forced-colors mode.
  expect(style.outlineStyle === 'none' || style.outlineColor === 'rgba(0, 0, 0, 0)').toBe(true)
  expect(layersOf(element)).toContain(ring)
}
