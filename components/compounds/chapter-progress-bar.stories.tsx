import type { Meta, StoryObj } from '@storybook/react-native-web-vite'
import { View } from 'react-native'
import { expect, screen, waitFor } from 'storybook/test'

import { ChapterProgressBar } from './chapter-progress-bar'

const TRACK_PX = 200

const meta: Meta<typeof ChapterProgressBar> = {
  title: 'Compounds/ChapterProgressBar',
  component: ChapterProgressBar,
  parameters: { layout: 'centered' },
  decorators: [
    (Story) => (
      <View style={{ width: TRACK_PX }} className="gap-3">
        <Story />
      </View>
    ),
  ],
}

export default meta
type Story = StoryObj<typeof ChapterProgressBar>

export const Tones: Story = {
  render: () => (
    <>
      <ChapterProgressBar percent={35} className="h-1.5" />
      <ChapterProgressBar percent={85} className="h-1.5" />
      <ChapterProgressBar percent={95} className="h-1.5" />
    </>
  ),
  play: async () => {
    const fills = await screen.findAllByTestId('chapter-progress-fill')
    expect(fills[0]).toHaveClass('bg-success-mark')
    expect(fills[1]).toHaveClass('bg-warning-mark')
    expect(fills[2]).toHaveClass('bg-danger-mark')
    expect(new Set(fills.map((fill) => getComputedStyle(fill).backgroundColor)).size).toBe(3)
    await waitFor(() => expect(fills[0].getBoundingClientRect().width).toBe(70))
  },
}

export const ClampsPercent: Story = {
  render: () => (
    <>
      <ChapterProgressBar percent={140} className="h-1.5" />
      <ChapterProgressBar percent={-5} className="h-1.5" />
      <ChapterProgressBar percent={Number.NaN} className="h-1.5" />
    </>
  ),
  play: async () => {
    const fills = await screen.findAllByTestId('chapter-progress-fill')
    await waitFor(() => expect(fills[0].getBoundingClientRect().width).toBe(TRACK_PX))
    expect(fills[1].getBoundingClientRect().width).toBe(0)
    expect(fills[2].getBoundingClientRect().width).toBe(0)
  },
}

export const TakesItsHeightFromClassName: Story = {
  args: { percent: 50, className: 'h-[3px]' },
  play: async () => {
    const fill = await screen.findByTestId('chapter-progress-fill')
    await waitFor(() => expect(fill.getBoundingClientRect().height).toBe(3))
  },
}
