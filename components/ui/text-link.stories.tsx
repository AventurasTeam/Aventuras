import type { Meta, StoryObj } from '@storybook/react-native-web-vite'
import { View } from 'react-native'
import { expect, fn, screen, userEvent, waitFor } from 'storybook/test'

import { expectFocusRing } from './focus-ring-probe'
import { TextLink } from './text-link'

const meta: Meta<typeof TextLink> = {
  title: 'Primitives/TextLink',
  component: TextLink,
  args: { label: 'Open the license', onPress: fn() },
  decorators: [
    (Story) => (
      <View style={{ width: 240 }}>
        <Story />
      </View>
    ),
  ],
}

export default meta
type Story = StoryObj<typeof TextLink>

const link = () => screen.getByRole('link')

/** Primary text, underlined at rest; hover lays the tint behind it. */
export const DrawsAsALink: Story = {
  args: { className: 'self-start' },
  play: async () => {
    const label = getComputedStyle(screen.getByText('Open the license'))
    // default-light's --fg-primary.
    await expect(label.color).toBe('rgb(10, 10, 10)')
    await expect(label.textDecorationLine).toBe('underline')
    await expect(getComputedStyle(link()).backgroundColor).toBe('rgba(0, 0, 0, 0)')
    await expect(link()).toHaveClass('active:bg-tint-press')

    // A real pointer: synthetic events don't set :hover. Outside Vitest there is none.
    const browser = await import('vitest/browser').catch(() => null)
    if (browser == null) return
    await browser.userEvent.hover(link())
    await waitFor(() => expect(getComputedStyle(link()).backgroundColor).toMatch(/ \/ 0\.12\)$/))
    await expect(getComputedStyle(screen.getByText('Open the license')).opacity).toBe('1')
    await expect(getComputedStyle(link()).opacity).toBe('1')
    await browser.userEvent.unhover(link())
  },
}

/** Tab rings it; Enter and a click each press it once. */
export const PressedByKeyAndClick: Story = {
  args: { className: 'self-start' },
  play: async ({ args }) => {
    await expectFocusRing(link())
    await userEvent.keyboard('{Enter}')
    await waitFor(() => expect(args.onPress).toHaveBeenCalledTimes(1))
    await userEvent.click(link())
    await waitFor(() => expect(args.onPress).toHaveBeenCalledTimes(2))
  },
}

/** Disabled: dimmed, out of the tab order, and deaf to a click and to Enter. */
export const Disabled: Story = {
  args: { disabled: true, className: 'self-start' },
  play: async ({ args }) => {
    await expect(link()).toHaveAttribute('aria-disabled', 'true')
    await expect(getComputedStyle(link()).opacity).toBe('0.5')
    await userEvent.tab()
    await expect(link()).not.toHaveFocus()
    await userEvent.click(link(), { pointerEventsCheck: 0 })
    link().focus()
    await userEvent.keyboard('{Enter}')
    await expect(args.onPress).not.toHaveBeenCalled()
  },
}

/** touch.md → Touch-target floor. */
export const PhoneFloor: Story = {
  args: { className: 'self-start' },
  globals: { viewport: { value: 'phone390' } },
  play: async () => {
    await waitFor(() => expect(getComputedStyle(link()).minHeight).toBe('44px'))
    const middle = (element: Element) => {
      const { top, height } = element.getBoundingClientRect()
      return top + height / 2
    }
    // The label sits in the middle of the grown box, not at its top.
    await expect(middle(screen.getByText('Open the license'))).toBeCloseTo(middle(link()), 0)
  },
}

/** A label with no break wraps inside the link's box. */
export const UnbrokenLabelStaysInItsBox: Story = {
  args: { className: 'self-start', label: `${'Unbroken'.repeat(10)}y` },
  play: async ({ canvasElement }) => {
    const box = canvasElement.querySelector('[style*="240px"]')!
    const right = link().getBoundingClientRect().right
    await expect(right).toBeLessThanOrEqual(box.getBoundingClientRect().right)
    await expect(link().scrollWidth).toBeLessThanOrEqual(link().clientWidth)
  },
}
