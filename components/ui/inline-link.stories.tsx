import type { Meta, StoryObj } from '@storybook/react-native-web-vite'
import { expect, fn, screen, userEvent, waitFor } from 'storybook/test'

import { expectFocusRing } from './focus-ring-probe'
import { InlineLink } from './inline-link'
import { Text } from './text'

const meta: Meta<typeof InlineLink> = {
  title: 'Primitives/InlineLink',
  component: InlineLink,
  args: { children: 'Story Settings · Memory', onPress: fn(), size: 'sm' },
  render: (args) => (
    <Text size="sm" variant="muted">
      Captures are off. Turn them on in <InlineLink {...args} />.
    </Text>
  ),
}

export default meta
type Story = StoryObj<typeof InlineLink>

const link = () => screen.getByRole('link', { name: 'Story Settings · Memory' })

/** Primary text, underlined at rest, in its sentence's size; a hover changes only the pointer. */
export const DrawsAsALink: Story = {
  play: async () => {
    const style = getComputedStyle(link())
    // default-light's --fg-primary.
    await expect(style.color).toBe('rgb(10, 10, 10)')
    await expect(style.textDecorationLine).toBe('underline')
    await expect(style.fontSize).toBe('14px')

    // A real pointer: synthetic events don't set :hover. Outside Vitest there is none.
    const browser = await import('vitest/browser').catch(() => null)
    if (browser == null) return
    await browser.userEvent.hover(link())
    await expect(getComputedStyle(link()).cursor).toBe('pointer')
    await expect(getComputedStyle(link()).backgroundColor).toBe('rgba(0, 0, 0, 0)')
    await expect(getComputedStyle(link()).opacity).toBe('1')
    await browser.userEvent.unhover(link())
  },
}

/** Tab rings it; Enter and a click each press it once. */
export const PressedByKeyAndClick: Story = {
  play: async ({ args }) => {
    await expectFocusRing(link())
    await userEvent.keyboard('{Enter}')
    await waitFor(() => expect(args.onPress).toHaveBeenCalledTimes(1))
    await userEvent.click(link())
    await waitFor(() => expect(args.onPress).toHaveBeenCalledTimes(2))
  },
}
