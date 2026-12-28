import type { Meta, StoryObj } from '@storybook/react-native-web-vite'
import { useState, type ReactElement } from 'react'
import { View } from 'react-native'
import { expect, screen, userEvent, waitFor, within } from 'storybook/test'

import { Button } from '@/components/ui/button'
import { Text } from '@/components/ui/text'
import { RETRIEVAL_TYPES } from '@/lib/retrieval'

import { DiffLine } from './diff-line'
import { box } from '../../stories/row-frame'
import { button, WAIT } from '../../stories/tab-plays'

const NO_DIFFERENCES = 'No differences. These are the captured values.'
const NOTHING = { seated: 0, dropped: 0, changed: 0 }
const EDIT = 'Apply an edit'

const meta: Meta<typeof DiffLine> = {
  title: 'Compounds/Diagnostics/Probe/DiffLine',
  component: DiffLine,
  parameters: { layout: 'padded' },
  args: { edited: true, counts: NOTHING, approximate: [], refused: [] },
}

export default meta
type Story = StoryObj<typeof DiffLine>

const line = () => screen.getByTestId('probe-diff-line')

/** What it draws and what it says, whole, so never beside the no-edit sentence. */
async function expectCounted(drawn: string, spoken: string): Promise<void> {
  await expect(line().textContent).toBe(drawn)
  await expect(line()).toHaveAccessibleName(spoken)
  await expect(screen.queryByText(NO_DIFFERENCES, { exact: false })).toBeNull()
}

export const NoEditYet: Story = {
  args: { edited: false },
  play: async () => {
    await expect(line().textContent).toBe(NO_DIFFERENCES)
    await expect(line()).toHaveAccessibleName(NO_DIFFERENCES)
  },
}

/** An edit that moves nothing is still an edit: three zeros, not the captured values' sentence. */
export const AnEditThatMovesNothing: Story = {
  play: async () => {
    await expectCounted(
      '+0 seated · −0 dropped · 0 changed',
      '0 newly seated, 0 newly dropped, 0 changed',
    )
  },
}

export const CountsWithTypesThatArentExact: Story = {
  args: {
    counts: { seated: 1, dropped: 2, changed: 1300 },
    approximate: ['lore'],
    refused: ['happenings'],
  },
  play: async () => {
    await expectCounted(
      "+1 seated · −2 dropped · 1,300 changed · Approximate: Lore · Can't simulate: Happenings",
      "1 newly seated, 2 newly dropped, 1,300 changed. Approximate: Lore. Can't simulate: Happenings",
    )
  },
}

export const EveryTypeRefused: Story = {
  args: { refused: RETRIEVAL_TYPES },
  play: async () => {
    const types = 'Entities, Lore, Happenings, Threads, Chapter summaries'
    await expectCounted(
      `+0 seated · −0 dropped · 0 changed · Can't simulate: ${types}`,
      `0 newly seated, 0 newly dropped, 0 changed. Can't simulate: ${types}`,
    )
  },
}

/** The counts alone, whatever else the result has to say, on one line of a phone's Sheet. */
export const Compact: Story = {
  args: {
    compact: true,
    counts: { seated: 1, dropped: 2, changed: 3 },
    approximate: ['lore'],
    refused: ['happenings'],
  },
  render: (args) => (
    <View style={{ width: 120 }}>
      <DiffLine {...args} />
    </View>
  ),
  play: async () => {
    await expectCounted(
      '+1 seated · −2 dropped · 3 changed',
      '1 newly seated, 2 newly dropped, 3 changed',
    )
    const text = within(line()).getByText(/seated/)
    await expect(box(text).height).toBeCloseTo(parseFloat(getComputedStyle(text).lineHeight), 0)
    // The whole line stands behind the Sheet and is the one that announces.
    await expect(line()).toHaveAttribute('aria-live', 'off')
  },
}

function Edited(): ReactElement {
  const [edited, setEdited] = useState(false)
  return (
    <View>
      <Button onPress={() => setEdited(true)}>
        <Text>{EDIT}</Text>
      </Button>
      <DiffLine
        edited={edited}
        counts={edited ? { seated: 0, dropped: 2, changed: 0 } : NOTHING}
        approximate={[]}
        refused={[]}
      />
    </View>
  )
}

/** One live region throughout: one mounted with its text would announce nothing. */
export const AnnouncesAChange: Story = {
  render: () => <Edited />,
  play: async () => {
    const region = screen.getByRole('status', { name: NO_DIFFERENCES })
    await expect(region).toHaveAttribute('aria-live', 'polite')
    await userEvent.click(button(EDIT))
    await waitFor(
      () => expect(region).toHaveAccessibleName('0 newly seated, 2 newly dropped, 0 changed'),
      WAIT,
    )
    await expect(screen.getByRole('status')).toBe(region)
  },
}
