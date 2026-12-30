import type { Meta, StoryObj } from '@storybook/react-native-web-vite'
import { expect, fn, screen, userEvent, waitFor } from 'storybook/test'

import { Banner } from './banner'
import { expectInsetFocusRing } from './focus-ring-probe'

const meta: Meta<typeof Banner> = {
  title: 'UI/Banner',
  component: Banner,
  parameters: { layout: 'fullscreen' },
  tags: ['autodocs'],
}
export default meta
type StoryT = StoryObj<typeof Banner>

export const AiNotConfigured: StoryT = {
  args: {
    message: 'AI generation not configured.',
    ctaLabel: 'Set up a provider →',
    onCta: fn(),
  },
}

const cta = () => screen.getByRole('link', { name: 'Set up a provider →' })

/** color.md → Links: the call to action is a link, ringed on Tab; Enter and a click each follow it. */
export const CtaByKeyAndClick: StoryT = {
  args: { ...AiNotConfigured.args, onCta: fn() },
  play: async ({ args }) => {
    const label = getComputedStyle(screen.getByText('Set up a provider →'))
    // default-light's --fg-primary.
    await expect(label.color).toBe('rgb(10, 10, 10)')
    await expect(label.textDecorationLine).toBe('underline')
    // Inset: the bar stands at the window's top edge, which cuts an outer ring off.
    await expectInsetFocusRing(cta())
    await userEvent.keyboard('{Enter}')
    await waitFor(() => expect(args.onCta).toHaveBeenCalledTimes(1))
    await userEvent.click(cta())
    await waitFor(() => expect(args.onCta).toHaveBeenCalledTimes(2))
  },
}

// A one-line message, so the link's box is what can set the bar's height.
const heightStory = (viewport: string, link: number, bar: number): StoryT => ({
  args: { ...AiNotConfigured.args, message: 'Not configured.' },
  globals: { viewport: { value: viewport } },
  play: async () => {
    const box = () => cta().getBoundingClientRect()
    await waitFor(() => expect(box().height).toBe(link))
    const host = screen.getByRole('alert').getBoundingClientRect()
    await expect(host.height).toBe(bar)
    // Inside the bar: what follows it would paint over anything past its edge.
    await expect(box().top).toBeGreaterThanOrEqual(host.top)
    await expect(box().bottom).toBeLessThanOrEqual(host.bottom)
  },
})

/** touch.md → Touch-target floor: the link takes 44 px, and a one-line bar stands 4 px taller. */
export const PhoneHeights: StoryT = heightStory('phone390', 44, 45)

export const TabletHeights: StoryT = heightStory('tablet', 20, 41)

export const DesktopHeights: StoryT = heightStory('desktop', 20, 41)
