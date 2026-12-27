import type { Meta, StoryObj } from '@storybook/react-native-web-vite'
import { useState } from 'react'
import { View } from 'react-native'
import { expect, screen, userEvent, waitFor } from 'storybook/test'

import { TierMark, waitForTier } from '@/hooks/tier-probe'

import { GroupRow } from './group-row'
import { box } from '../../stories/row-frame'
import { PHONE, WAIT } from '../../stories/tab-plays'

const OPENS = 'Active and in-scene entities (2), 1,320 tokens'
const TAGGED = 'Brass key, held, 1,020 tokens'

/** One of each form: a group that opens, a plain row, and a plain row with a tag. */
function ThreeForms() {
  const [open, setOpen] = useState(false)
  return (
    <View className="bg-bg-base">
      <TierMark />
      <GroupRow
        label="Active and in-scene entities (2)"
        tokens={1320}
        open={open}
        onToggle={() => setOpen(!open)}
      >
        <GroupRow label="Aria" tokens={1200} />
        <GroupRow label="Kael" tokens={120} />
      </GroupRow>
      <GroupRow label="Recent buffer" tokens={1820} />
      <GroupRow label="Brass key" tokens={20} tag="held" />
    </View>
  )
}

const meta: Meta<typeof ThreeForms> = {
  title: 'Compounds/Diagnostics/Probe/GroupRow',
  component: ThreeForms,
  parameters: { layout: 'fullscreen' },
}

export default meta
type Story = StoryObj<typeof ThreeForms>

const group = () => screen.getByRole('button', { name: OPENS })
/** The row a label is on. */
function rowOf(label: string): HTMLElement {
  const row = screen.getByText(label).closest<HTMLElement>('[data-testid="probe-group-row"]')
  if (row === null) throw new Error(`No row labelled ${label}`)
  return row
}
const textsOf = (row: HTMLElement) =>
  Array.from(row.children, (part) => part.textContent ?? '').filter((text) => text !== '')
const glyphOf = (row: HTMLElement) => row.querySelector('svg')?.innerHTML
const expectOpen = (open: boolean) =>
  waitFor(() => expect(group()).toHaveAttribute('aria-expanded', String(open)), WAIT)

/** The group alone is a button; its rows are there only while it is open, set in under it. */
export const Forms: Story = {
  play: async () => {
    await waitForTier('desktop', WAIT)
    await expect(screen.getAllByRole('button')).toEqual([group()])
    await expectOpen(false)
    await expect(screen.queryByText('Aria')).toBeNull()
    const closedGlyph = glyphOf(group())
    await expect(closedGlyph).toBeDefined()

    await userEvent.click(group())
    await expectOpen(true)
    await expect(glyphOf(group())).not.toBe(closedGlyph)
    const label = screen.getByText('Active and in-scene entities (2)')
    await expect(box(screen.getByText('Aria')).left).toBeGreaterThan(box(label).left)
    await expect(textsOf(rowOf('Aria'))).toEqual(['Aria', '1,200'])
    await expect(textsOf(rowOf('Kael'))).toEqual(['Kael', '120'])

    await userEvent.click(group())
    await expectOpen(false)
    await expect(screen.queryByText('Aria')).toBeNull()

    const plain = rowOf('Recent buffer')
    await expect(textsOf(plain)).toEqual(['Recent buffer', '1,820'])
    await expect(plain.getAttribute('role')).toBeNull()
    await expect(plain.querySelector('svg')).toBeNull()
    // No chevron, and still in the label column.
    await expect(box(screen.getByText('Recent buffer')).left).toBeCloseTo(box(label).left, 0)
    await expect(textsOf(rowOf('Brass key'))).toEqual(['Brass key', 'held', '20'])
  },
}

/** A button is named by its own words alone, so they say the tag too. */
export const TaggedGroupSaysItsTag: Story = {
  render: () => (
    <View className="bg-bg-base">
      <TierMark />
      <GroupRow label="Brass key" tag="held" tokens={1020} onToggle={() => {}} />
    </View>
  ),
  play: async () => {
    await waitForTier('desktop', WAIT)
    await expect(screen.getByRole('button', { name: TAGGED })).toHaveAttribute(
      'aria-expanded',
      'false',
    )
  },
}

/** Compact, so only the phone floor makes 44 px. */
export const PhoneTapTarget: Story = {
  globals: { ...PHONE, density: 'compact' },
  play: async () => {
    await waitForTier('phone', WAIT)
    await expect(box(group()).height).toBeGreaterThanOrEqual(44)
    for (const figure of screen.getAllByTestId('probe-group-tokens')) {
      const row = figure.closest<HTMLElement>('[data-testid="probe-group-row"]')!
      await expect(box(figure).right).toBeLessThanOrEqual(box(row).right)
    }
  },
}
