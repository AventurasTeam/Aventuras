import type { Meta, StoryObj } from '@storybook/react-native-web-vite'
import { View } from 'react-native'
import { expect, fn, screen, userEvent } from 'storybook/test'

import { CaptureEmpty } from './capture-empty'

const meta: Meta<typeof CaptureEmpty> = {
  title: 'Compounds/Diagnostics/ProbeCaptureEmpty',
  component: CaptureEmpty,
  parameters: { layout: 'padded' },
  args: { onOpenStorySettings: fn() },
  render: (args) => (
    <View testID="frame">
      <CaptureEmpty {...args} />
    </View>
  ),
}

export default meta
type Story = StoryObj<typeof CaptureEmpty>

/** The sentence, and no button: what changes each of these is elsewhere on the screen. */
const reads =
  (text: string): NonNullable<Story['play']> =>
  async () => {
    await expect(screen.getByTestId('frame').textContent).toBe(text)
    await expect(screen.queryByRole('button')).toBeNull()
    await expect(screen.queryByRole('link')).toBeNull()
  }

export const NoneWithTheProbeOn: Story = {
  args: { kind: 'none-probe-on' },
  play: reads('No captures yet. The next turn in this story writes one.'),
}

/** The place's name is the link: the tab has no switch of its own. */
export const NoneWithTheProbeOff: Story = {
  args: { kind: 'none-probe-off' },
  play: async ({ args }) => {
    await expect(screen.getByTestId('frame').textContent).toBe(
      'The probe is off for this story, so its turns write no captures. Turn it on in Story Settings · Memory',
    )
    await expect(screen.queryByRole('button')).toBeNull()
    const link = screen.getByRole('link', { name: 'Story Settings · Memory' })
    await userEvent.click(link)
    await expect(args.onOpenStorySettings).toHaveBeenCalledTimes(1)
    link.focus()
    await userEvent.keyboard('{Enter}')
    await expect(args.onOpenStorySettings).toHaveBeenCalledTimes(2)
  },
}

export const NoneOnTheBranch: Story = {
  args: { kind: 'none-on-branch' },
  play: reads(
    'No captures on this branch. A fork starts with none; the branch it came from keeps its own.',
  ),
}

export const NoMatch: Story = {
  args: { kind: 'no-match' },
  play: reads('No captures match this filter.'),
}
