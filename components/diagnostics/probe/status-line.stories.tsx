import type { Meta, StoryObj } from '@storybook/react-native-web-vite'
import type { ReactNode } from 'react'
import { View } from 'react-native'
import { expect, fn, screen, userEvent } from 'storybook/test'

import { expectFocusRing } from '@/components/ui/focus-ring-probe'
import { Text } from '@/components/ui/text'
import type { StoryCaptureTotals } from '@/lib/probe'

import { FailedWritesLine } from './failed-writes-line'
import { ProbeNotice } from './probe-notice'
import { StatusLine } from './status-line'

const TOTALS: StoryCaptureTotals = {
  count: 47,
  storedBytes: 4_600_000,
  byBranch: new Map([
    ['br_main', { count: 12, storedBytes: 1_200_000 }],
    ['br_fork', { count: 35, storedBytes: 3_400_000 }],
  ]),
  oldest: null,
  newest: null,
}
const NO_CAPTURES: StoryCaptureTotals = {
  count: 0,
  storedBytes: 0,
  byBranch: new Map(),
  oldest: null,
  newest: null,
}

function Frame({ children }: { children: ReactNode }) {
  return <View testID="frame">{children}</View>
}

const meta: Meta<typeof StatusLine> = {
  title: 'Compounds/Diagnostics/ProbeStatusLine',
  component: StatusLine,
  parameters: { layout: 'padded' },
  args: { probe: 'on', totals: TOTALS, branchId: 'br_main', onOpenStorySettings: fn() },
  render: (args) => (
    <Frame>
      <StatusLine {...args} />
    </Frame>
  ),
}

export default meta
type Story = StoryObj<typeof StatusLine>

const frame = () => screen.getByTestId('frame')
const link = (name: string) => screen.getByRole('link', { name })
const reads =
  (text: string): NonNullable<Story['play']> =>
  async () => {
    await expect(frame().textContent).toBe(text)
  }

export const On: Story = {
  play: reads('Probe on · 47 of 100 captures · 12 on this branch · 4.6 MB'),
}

export const OnAtTheCap: Story = {
  args: { totals: { ...TOTALS, count: 100, storedBytes: 9_600_000 } },
  play: reads(
    'Probe on · 100 of 100 captures · 12 on this branch · 9.6 MB · each new capture replaces the oldest',
  ),
}

export const OnWithNone: Story = {
  args: { totals: NO_CAPTURES },
  play: reads('Probe on · 0 of 100 captures'),
}

/** A branch with no captures has no row in the totals, and reads as 0. */
export const OnWithNoneOnTheBranch: Story = {
  args: { branchId: 'br_new' },
  play: reads('Probe on · 47 of 100 captures · 0 on this branch · 4.6 MB'),
}

export const Off: Story = {
  args: { probe: 'off' },
  play: async ({ args }) => {
    await expect(frame().textContent).toBe(
      'Probe off for this story · 47 captures kept · 12 on this branch · 4.6 MB · Story Settings · Memory',
    )
    await expectFocusRing(link('Story Settings · Memory'))
    await userEvent.click(link('Story Settings · Memory'))
    await expect(args.onOpenStorySettings).toHaveBeenCalledTimes(1)
    link('Story Settings · Memory').focus()
    await userEvent.keyboard('{Enter}')
    await expect(args.onOpenStorySettings).toHaveBeenCalledTimes(2)
  },
}

/** Nothing is written while the switch is off, so the cap has nothing to replace. */
export const OffWithTheCapReached: Story = {
  args: { probe: 'off', totals: { ...TOTALS, count: 100, storedBytes: 9_600_000 } },
  play: reads(
    'Probe off for this story · 100 captures kept · 12 on this branch · 9.6 MB · Story Settings · Memory',
  ),
}

export const OffWithOne: Story = {
  args: {
    probe: 'off',
    totals: {
      ...TOTALS,
      count: 1,
      storedBytes: 97_000,
      byBranch: new Map([['br_main', { count: 1, storedBytes: 97_000 }]]),
    },
  },
  play: reads(
    'Probe off for this story · 1 capture kept · 1 on this branch · 97 KB · Story Settings · Memory',
  ),
}

export const OffWithNone: Story = {
  args: { probe: 'off', totals: NO_CAPTURES },
  play: reads('Probe off for this story · Story Settings · Memory'),
}

export const OnBeforeTheTotalsLand: Story = {
  args: { totals: null },
  play: reads('Probe on'),
}

export const OffBeforeTheTotalsLand: Story = {
  args: { probe: 'off', totals: null },
  play: reads('Probe off for this story · Story Settings · Memory'),
}

/** On a cold link the totals can land before the story's row: the line claims neither switch. */
export const TotalsBeforeTheSwitch: Story = {
  args: { probe: null },
  play: reads('47 of 100 captures · 12 on this branch · 4.6 MB'),
}

export const TotalsBeforeTheSwitchAtTheCap: Story = {
  args: { probe: null, totals: { ...TOTALS, count: 100, storedBytes: 9_600_000 } },
  play: reads('100 of 100 captures · 12 on this branch · 9.6 MB'),
}

export const NothingKnownYet: Story = {
  args: { probe: null, totals: null },
  play: async () => {
    await expect(frame().childElementCount).toBe(0)
  },
}

const openLogs = fn()

export const ThreeFailedWrites: Story = {
  render: () => (
    <Frame>
      <FailedWritesLine count={3} onOpenLogs={openLogs} />
    </Frame>
  ),
  play: async () => {
    openLogs.mockClear()
    await expect(frame().textContent).toBe(
      "The last 3 captures couldn't be saved. The Logs tab has the errors.",
    )
    await expectFocusRing(link('Logs'))
    await userEvent.click(link('Logs'))
    await expect(openLogs).toHaveBeenCalledTimes(1)
    link('Logs').focus()
    await userEvent.keyboard('{Enter}')
    await expect(openLogs).toHaveBeenCalledTimes(2)
  },
}

export const OneFailedWrite: Story = {
  render: () => (
    <Frame>
      <FailedWritesLine count={1} onOpenLogs={openLogs} />
    </Frame>
  ),
  play: reads("The last capture couldn't be saved. The Logs tab has the errors."),
}

/** Outside the hub, `Logs` has no tab to open. */
export const FailedWritesWithNoLink: Story = {
  render: () => (
    <Frame>
      <FailedWritesLine count={3} />
    </Frame>
  ),
  play: async () => {
    await expect(frame().textContent).toBe(
      "The last 3 captures couldn't be saved. The Logs tab has the errors.",
    )
    await expect(screen.queryByRole('link')).toBeNull()
  },
}

export const NoFailedWrites: Story = {
  render: () => (
    <Frame>
      <FailedWritesLine count={0} onOpenLogs={openLogs} />
    </Frame>
  ),
  play: async () => {
    await expect(frame().childElementCount).toBe(0)
  },
}

/** Both tones: the text is primary over the tint, a bare string's too, and the glyphs differ. */
export const NoticeTones: Story = {
  render: () => (
    <View className="gap-3">
      <Text>Primary text</Text>
      <View testID="warning-notice">
        <ProbeNotice tone="warning">A warning.</ProbeNotice>
      </View>
      <View testID="danger-notice">
        <ProbeNotice tone="danger">
          <Text size="sm">A failure.</Text>
        </ProbeNotice>
      </View>
    </View>
  ),
  play: async () => {
    const colour = (text: string) => getComputedStyle(screen.getByText(text)).color
    await expect(colour('A warning.')).toBe(colour('Primary text'))
    await expect(colour('A failure.')).toBe(colour('Primary text'))

    const glyph = (notice: string) => screen.getByTestId(notice).querySelector('svg')
    // A triangle against a circle: the shape differs, not the colour alone.
    await expect(glyph('warning-notice')?.querySelector('circle')).toBeNull()
    await expect(glyph('danger-notice')?.querySelector('circle')).not.toBeNull()
    await expect(glyph('warning-notice')).toHaveAttribute('aria-hidden', 'true')
    await expect(glyph('danger-notice')).toHaveAttribute('aria-hidden', 'true')
  },
}
